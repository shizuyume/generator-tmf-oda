// Shell of this app: brand, theme storage key and the sidebar pages (in order).
import type { ComponentType, ReactNode } from 'react';
import { Bell, Database, Grid3x3, History, KeyRound, LayoutDashboard, Lock, MapPin, ScrollText, ShieldCheck, Upload, Users } from 'lucide-react';
import OverviewPage from '../pages/overview';
import Department from '../exposes/Department';
import User from '../exposes/User';
import Role from '../exposes/Role';
import Menu from '../exposes/Menu';
import RoleMenuPermission from '../exposes/RoleMenuPermission';
import UserRole from '../exposes/UserRole';
import ClientRegistration from '../exposes/ClientRegistration';
import ClientCompany from '../exposes/ClientCompany';
import TalentProfile from '../exposes/TalentProfile';
import Favorite from '../exposes/Favorite';
import HireRequest from '../exposes/HireRequest';
import ClientTalentAssignment from '../exposes/ClientTalentAssignment';
import WorkShift from '../exposes/WorkShift';
import ShiftAssignment from '../exposes/ShiftAssignment';
import Attendance from '../exposes/Attendance';
import LeaveQuota from '../exposes/LeaveQuota';
import Request from '../exposes/Request';
import RequestHistory from '../exposes/RequestHistory';
import WeeklyReport from '../exposes/WeeklyReport';
import Assessment from '../exposes/Assessment';
import CalendarEvent from '../exposes/CalendarEvent';
import Notification from '../exposes/Notification';
import ExportJob from '../exposes/ExportJob';
import AuditLog from '../exposes/AuditLog';

export interface NavItem {
  path: string;
  label: string;
  icon: ReactNode;
  page: ComponentType;
}

export const BRAND = {
  logoLetter: 'J',
  title: 'JAHRA Talent Management Platform',
  caption: 'Portal',
};

export const THEME_STORAGE_KEY = 'jahra-talent-management-portal:theme';

export const NAV_ITEMS: NavItem[] = [
  { path: '/', label: 'Beranda', icon: <LayoutDashboard size={18} />, page: OverviewPage },
  { path: '/department', label: 'Departemen', icon: <Database size={18} />, page: Department },
  { path: '/user', label: 'Pengguna', icon: <Users size={18} />, page: User },
  { path: '/role', label: 'Role', icon: <ShieldCheck size={18} />, page: Role },
  { path: '/menu', label: 'Menu', icon: <Lock size={18} />, page: Menu },
  { path: '/role-menu-permission', label: 'Hak akses menu', icon: <Grid3x3 size={18} />, page: RoleMenuPermission },
  { path: '/user-role', label: 'Role pengguna', icon: <KeyRound size={18} />, page: UserRole },
  { path: '/client-registration', label: 'Registrasi klien', icon: <Database size={18} />, page: ClientRegistration },
  { path: '/client-company', label: 'Perusahaan klien', icon: <MapPin size={18} />, page: ClientCompany },
  { path: '/talent-profile', label: 'Profil talenta', icon: <Database size={18} />, page: TalentProfile },
  { path: '/favorite', label: 'Talenta favorit', icon: <Database size={18} />, page: Favorite },
  { path: '/hire-request', label: 'Hire request', icon: <Database size={18} />, page: HireRequest },
  { path: '/client-talent-assignment', label: 'Penugasan talenta', icon: <Database size={18} />, page: ClientTalentAssignment },
  { path: '/work-shift', label: 'Shift kerja', icon: <Database size={18} />, page: WorkShift },
  { path: '/shift-assignment', label: 'Jadwal karyawan', icon: <Database size={18} />, page: ShiftAssignment },
  { path: '/attendance', label: 'Absensi', icon: <Database size={18} />, page: Attendance },
  { path: '/leave-quota', label: 'Kuota cuti', icon: <Database size={18} />, page: LeaveQuota },
  { path: '/request', label: 'Pengajuan', icon: <Database size={18} />, page: Request },
  { path: '/request-history', label: 'Riwayat status pengajuan', icon: <History size={18} />, page: RequestHistory },
  { path: '/weekly-report', label: 'Laporan mingguan', icon: <Database size={18} />, page: WeeklyReport },
  { path: '/assessment', label: 'Penilaian talenta', icon: <Database size={18} />, page: Assessment },
  { path: '/calendar-event', label: 'Event dan hari libur', icon: <Bell size={18} />, page: CalendarEvent },
  { path: '/notification', label: 'Notifikasi', icon: <Database size={18} />, page: Notification },
  { path: '/export-job', label: 'Ekspor Excel', icon: <Upload size={18} />, page: ExportJob },
  { path: '/audit-log', label: 'Catatan audit', icon: <ScrollText size={18} />, page: AuditLog },
];
