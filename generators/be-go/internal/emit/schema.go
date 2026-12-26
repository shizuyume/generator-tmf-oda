package emit

import (
	"fmt"
	"slices"
	"strings"

	"tmfoda/internal/gen"
	"tmfoda/internal/render"
)

// Schema snapshots a component's tables: table → column → SQL definition.
func Schema(c *gen.Component) map[string]map[string]string {
	out := map[string]map[string]string{}
	for _, m := range c.Models {
		cols := map[string]string{}
		for _, f := range m.Fields {
			cols[f.Column] = columnDef(f)
		}
		out[m.Table] = cols
	}
	return out
}

// Uniques snapshots the unique attributes: table → columns.
func Uniques(c *gen.Component) map[string][]string { return perTable(c, uniqueKeys) }

// LookUps snapshots the columns rows are looked up by: table → columns.
func LookUps(c *gen.Component) map[string][]string { return perTable(c, lookUpKeys) }

func perTable(c *gen.Component, keys func(*gen.Model) []string) map[string][]string {
	out := map[string][]string{}
	for _, m := range c.Models {
		if k := keys(m); len(k) > 0 {
			out[m.Table] = append(out[m.Table], k...)
		}
	}
	return out
}

// uniqueKeys names what is unique in a table: a column, or several with + between; among the
// rows with a status it ends with =<status>, which the last column has then.
func uniqueKeys(m *gen.Model) []string {
	var out []string
	for _, f := range m.Unique {
		out = append(out, f.Column)
	}
	for _, u := range m.UniqueSets {
		out = append(out, strings.Join(u.Columns(), "+"))
	}
	for _, o := range m.Once {
		out = append(out, o.Key())
	}
	return out
}

func lookUpKeys(m *gen.Model) []string {
	var out []string
	for _, columns := range m.LookUps {
		out = append(out, strings.Join(columns, "+"))
	}
	return out
}

func lookUpIndex(m *gen.Model, key string) (create, drop string) {
	var on []string
	for _, c := range strings.Split(key, "+") {
		on = append(on, render.SQLIdent(c))
	}
	name := render.SQLIdent(render.Constraint("ix", m.Table, gen.IndexOf(key)))
	return fmt.Sprintf("CREATE INDEX %s ON %s (%s);", name, render.SQLIdent(m.Table), strings.Join(on, ", ")), fmt.Sprintf("DROP INDEX IF EXISTS %s;", name)
}

func uniqueIndex(m *gen.Model, key string) (create, drop string) {
	var on, where []string
	if m.HasRole(gen.RoleDeletedAt) {
		where = append(where, `"deleted_at" IS NULL`)
	}
	of, status, among := strings.Cut(key, "=")
	columns := strings.Split(of, "+")
	if among {
		last := len(columns) - 1
		where = append(where, render.SQLIdent(columns[last])+" = '"+strings.ReplaceAll(status, "'", "''")+"'")
		columns = columns[:last]
	}
	for _, c := range columns {
		text := slices.ContainsFunc(m.Fields, func(f *gen.Field) bool { return f.Column == c && f.Base == gen.TString && f.Role == "" })
		if text {
			on = append(on, render.UniqueExpr(c))
		} else {
			on = append(on, render.SQLIdent(c))
		}
		if len(columns) == 1 && !among {
			where = append(where, render.SQLIdent(c)+" <> ''")
		}
	}
	name := render.SQLIdent(render.Constraint("uq", m.Table, gen.IndexOf(key)))
	cond := ""
	if len(where) > 0 {
		cond = " WHERE " + strings.Join(where, " AND ")
	}
	return fmt.Sprintf("-- Fails while two live rows share a value; look for them first.\nCREATE UNIQUE INDEX %s ON %s (%s)%s;",
		name, render.SQLIdent(m.Table), strings.Join(on, ", "), cond), fmt.Sprintf("DROP INDEX IF EXISTS %s;", name)
}

func columnDef(f *gen.Field) string {
	s := f.DBType
	if f.NotNull {
		s += " NOT NULL"
	}
	if f.Default != "" {
		s += " DEFAULT " + f.Default
	}
	return s
}

// Relations snapshots the foreign keys: table.column → the table it points to.
func Relations(c *gen.Component) map[string]string {
	out := map[string]string{}
	for _, m := range c.Models {
		if m.Owner != nil {
			out[m.Table+"."+m.Owner.Column] = m.OwnerModel.Table
		}
		for _, rf := range m.Refs {
			out[m.Table+"."+rf.FK.Column] = rf.Model.Table
		}
	}
	return out
}

// Before is what the database has from the last time.
type Before struct {
	Schema          map[string]map[string]string
	Unique, LookUps map[string][]string
	// Relations is only recorded for a solution; nil: whether one points somewhere else now is not known.
	Relations map[string]string
	// Kept: a table that is no longer generated stays as it is, and there is nothing to do about it.
	Kept bool
}

// Diff compares the previous snapshot with the current component of a service on its own.
func Diff(prev map[string]map[string]string, unique, lookUps map[string][]string, c *gen.Component) (up, down string, notes []string) {
	return Before{Schema: prev, Unique: unique, LookUps: lookUps}.Diff(c)
}

// Diff compares what was there with the current component. Additive changes (new
// tables, new columns) become SQL; anything destructive or type-changing is
// written as a commented MANUAL step and reported, because guessing a rename or
// a data conversion loses data.
func (b Before) Diff(c *gen.Component) (up, down string, notes []string) {
	prev, unique, lookUps := b.Schema, b.Unique, b.LookUps
	cur := Schema(c)
	var u, d, fks []string // FKs go after every CREATE TABLE, so targets exist
	byTable := map[string]*gen.Model{}
	for _, m := range c.Models {
		byTable[m.Table] = m
	}
	tables := keys(cur)
	for _, t := range tables {
		m := byTable[t]
		old, existed := prev[t]
		if !existed {
			var cols []string
			for _, f := range m.Fields {
				cols = append(cols, "    "+render.SQLIdent(f.Column)+" "+columnDef(f))
			}
			u = append(u, fmt.Sprintf("CREATE TABLE %s (\n%s,\n    PRIMARY KEY (\"id\")\n);", render.SQLIdent(t), strings.Join(cols, ",\n")))
			if m.Owner != nil {
				fks = append(fks, foreignKey(t, m.Owner.Column, m.OwnerModel.Table, "CASCADE"))
			}
			if m.Nest != nil {
				for _, f := range m.Nest.Keys() {
					fks = append(fks, foreignKey(t, f.Column, t, "CASCADE"))
				}
			}
			for _, rf := range m.Refs {
				fks = append(fks, foreignKey(t, rf.FK.Column, rf.Model.Table, "SET NULL"))
			}
			d = append([]string{fmt.Sprintf("DROP TABLE IF EXISTS %s CASCADE;", render.SQLIdent(t))}, d...)
			continue
		}
		for _, f := range m.Fields {
			def, had := old[f.Column]
			switch {
			case !had:
				nullable := gen.Field{DBType: f.DBType, Default: f.Default, NotNull: f.NotNull && f.Default != ""}
				u = append(u, fmt.Sprintf("ALTER TABLE %s ADD COLUMN %s %s;", render.SQLIdent(t), render.SQLIdent(f.Column), columnDef(&nullable)))
				d = append([]string{fmt.Sprintf("ALTER TABLE %s DROP COLUMN IF EXISTS %s;", render.SQLIdent(t), render.SQLIdent(f.Column))}, d...)
				if m.Owner == f {
					fks = append(fks, foreignKey(t, f.Column, m.OwnerModel.Table, "CASCADE"))
				}
				if m.Nest != nil && slices.Contains(m.Nest.Keys(), f) {
					fks = append(fks, foreignKey(t, f.Column, t, "CASCADE"))
				}
				for _, rf := range m.Refs {
					if rf.FK == f {
						fks = append(fks, foreignKey(t, f.Column, rf.Model.Table, "SET NULL"))
					}
				}
				if f.NotNull && f.Default == "" {
					notes = append(notes, fmt.Sprintf("%s.%s was added as nullable; backfill it, then add NOT NULL in a later migration", t, f.Column))
				}
			case def != columnDef(f):
				u = append(u, fmt.Sprintf("-- MANUAL: %s.%s changed from %q to %q; write the conversion by hand.", t, f.Column, def, columnDef(f)))
				notes = append(notes, fmt.Sprintf("%s.%s changed definition; the migration only records it as a MANUAL step", t, f.Column))
			}
		}
		for _, col := range keys(old) {
			if _, ok := cur[t][col]; !ok {
				u = append(u, fmt.Sprintf("-- MANUAL: column %s.%s is no longer generated; drop it once its data is migrated.", t, col))
				notes = append(notes, fmt.Sprintf("%s.%s is no longer generated (not dropped automatically)", t, col))
			}
		}
	}
	follow := func(m *gen.Model, was, now []string, index func(*gen.Model, string) (create, drop string)) {
		for _, key := range now {
			if !slices.Contains(was, key) {
				create, drop := index(m, key)
				fks = append(fks, create)
				d = append([]string{drop}, d...)
			}
		}
		for _, key := range was {
			if !slices.Contains(now, key) {
				create, drop := index(m, key)
				u = append(u, drop)
				d = append(d, create)
			}
		}
	}
	for _, t := range tables {
		m := byTable[t]
		follow(m, unique[t], uniqueKeys(m), uniqueIndex)
		follow(m, lookUps[t], lookUpKeys(m), lookUpIndex)
	}
	now := Relations(c)
	for _, at := range keys(b.Relations) {
		if to, ok := now[at]; ok && to != b.Relations[at] {
			u = append(u, fmt.Sprintf("-- MANUAL: %s pointed to %s and now points to %s; move its values, then replace the foreign key.", at, b.Relations[at], to))
			notes = append(notes, fmt.Sprintf("%s points to %s instead of %s; the migration only records it as a MANUAL step", at, to, b.Relations[at]))
		}
	}
	for _, t := range keys(prev) {
		if _, ok := cur[t]; !ok && !b.Kept {
			u = append(u, fmt.Sprintf("-- MANUAL: table %s is no longer generated; drop it once its data is migrated.", t))
			notes = append(notes, fmt.Sprintf("table %s is no longer generated (not dropped automatically)", t))
		}
	}
	u = append(u, fks...)
	if len(u) == 0 {
		return "", "", notes
	}
	head := "-- Generated by tmfoda from a schema change. Review before applying.\n"
	return head + strings.Join(u, "\n") + "\n", head + strings.Join(d, "\n") + "\n", notes
}

func foreignKey(table, column, target, onDelete string) string {
	return fmt.Sprintf("ALTER TABLE %s ADD CONSTRAINT %s FOREIGN KEY (%s) REFERENCES %s (\"id\") ON DELETE %s;\nCREATE INDEX %s ON %s (%s);",
		render.SQLIdent(table), render.SQLIdent(render.Constraint("fk", table, column)), render.SQLIdent(column),
		render.SQLIdent(target), onDelete, render.SQLIdent(render.Constraint("ix", table, column)), render.SQLIdent(table), render.SQLIdent(column))
}

func keys[V any](m map[string]V) []string {
	out := make([]string, 0, len(m))
	for k := range m {
		out = append(out, k)
	}
	slices.Sort(out)
	return out
}
