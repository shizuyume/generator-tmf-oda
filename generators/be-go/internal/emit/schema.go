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
func Uniques(c *gen.Component) map[string][]string {
	out := map[string][]string{}
	for _, m := range c.Models {
		for _, f := range m.Unique {
			out[m.Table] = append(out[m.Table], f.Column)
		}
	}
	return out
}

func uniqueIndex(m *gen.Model, column string) (create, drop string) {
	name := render.SQLIdent(render.Constraint("uq", m.Table, column))
	live := ""
	if m.HasRole(gen.RoleDeletedAt) {
		live = `"deleted_at" IS NULL AND `
	}
	return fmt.Sprintf("-- Fails while two live rows share a value; look for them first.\nCREATE UNIQUE INDEX %s ON %s (%s) WHERE %s%s <> '';",
		name, render.SQLIdent(m.Table), render.UniqueExpr(column), live, render.SQLIdent(column)), fmt.Sprintf("DROP INDEX IF EXISTS %s;", name)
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

// Diff compares the previous snapshot with the current component. Additive
// changes (new tables, new columns) become SQL; anything destructive or
// type-changing is written as a commented MANUAL step and reported, because
// guessing a rename or a data conversion loses data.
func Diff(prev map[string]map[string]string, unique map[string][]string, c *gen.Component) (up, down string, notes []string) {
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
	for _, t := range tables {
		m := byTable[t]
		for _, f := range m.Unique {
			if !slices.Contains(unique[t], f.Column) {
				create, drop := uniqueIndex(m, f.Column)
				fks = append(fks, create)
				d = append([]string{drop}, d...)
			}
		}
		for _, col := range unique[t] {
			if !slices.ContainsFunc(m.Unique, func(f *gen.Field) bool { return f.Column == col }) {
				create, drop := uniqueIndex(m, col)
				u = append(u, drop)
				d = append(d, create)
			}
		}
	}
	for _, t := range keys(prev) {
		if _, ok := cur[t]; !ok {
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
