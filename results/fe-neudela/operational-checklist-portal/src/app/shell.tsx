// Shell of this app: brand, theme storage key and the sidebar pages (in order).
import type { ComponentType, ReactNode } from 'react';
import { BadgeCheck, ClipboardCheck, ClipboardList, Database, FileText, Filter, Grid3x3, History, Image, KeyRound, LayoutDashboard, LayoutTemplate, ListChecks, Lock, MapPin, MessageSquareText, ScrollText, Send, ShieldCheck, Signature, Users } from 'lucide-react';
import OverviewPage from '../pages/overview';
import OperationalDomain from '../exposes/OperationalDomain';
import FormType from '../exposes/FormType';
import WorkType from '../exposes/WorkType';
import Division from '../exposes/Division';
import Building from '../exposes/Building';
import Floor from '../exposes/Floor';
import Area from '../exposes/Area';
import DivisionBuilding from '../exposes/DivisionBuilding';
import User from '../exposes/User';
import Role from '../exposes/Role';
import Permission from '../exposes/Permission';
import RolePermission from '../exposes/RolePermission';
import UserAccessMapping from '../exposes/UserAccessMapping';
import UserAccessDomain from '../exposes/UserAccessDomain';
import UserAssignment from '../exposes/UserAssignment';
import UserGroup from '../exposes/UserGroup';
import UserGroupMember from '../exposes/UserGroupMember';
import AccessReview from '../exposes/AccessReview';
import AccessReviewItem from '../exposes/AccessReviewItem';
import ChecklistTemplate from '../exposes/ChecklistTemplate';
import TemplateVersion from '../exposes/TemplateVersion';
import TemplateAssignment from '../exposes/TemplateAssignment';
import TemplateAssignmentTarget from '../exposes/TemplateAssignmentTarget';
import TemplateAssignmentAssignee from '../exposes/TemplateAssignmentAssignee';
import Checklist from '../exposes/Checklist';
import StatusHistory from '../exposes/StatusHistory';
import ChecklistSubmission from '../exposes/ChecklistSubmission';
import ChecklistAnswer from '../exposes/ChecklistAnswer';
import ChecklistAttachment from '../exposes/ChecklistAttachment';
import DigitalSignature from '../exposes/DigitalSignature';
import Verification from '../exposes/Verification';
import NotificationRule from '../exposes/NotificationRule';
import Notification from '../exposes/Notification';
import AppConfiguration from '../exposes/AppConfiguration';
import AuditLog from '../exposes/AuditLog';

export interface NavItem {
  path: string;
  label: string;
  icon: ReactNode;
  page: ComponentType;
}

export const BRAND = {
  logoLetter: 'C',
  title: 'Checklist Operasional',
  caption: 'Portal',
};

export const THEME_STORAGE_KEY = 'operational-checklist-portal:theme';

export const NAV_ITEMS: NavItem[] = [
  { path: '/', label: 'Beranda', icon: <LayoutDashboard size={18} />, page: OverviewPage },
  { path: '/operational-domain', label: 'Bidang operasional', icon: <Database size={18} />, page: OperationalDomain },
  { path: '/form-type', label: 'Jenis form', icon: <Database size={18} />, page: FormType },
  { path: '/work-type', label: 'Jenis pekerjaan', icon: <Database size={18} />, page: WorkType },
  { path: '/division', label: 'Divisi', icon: <Database size={18} />, page: Division },
  { path: '/building', label: 'Gedung', icon: <Database size={18} />, page: Building },
  { path: '/floor', label: 'Lantai', icon: <Database size={18} />, page: Floor },
  { path: '/area', label: 'Area', icon: <Database size={18} />, page: Area },
  { path: '/division-building', label: 'Divisi per gedung', icon: <MapPin size={18} />, page: DivisionBuilding },
  { path: '/user', label: 'Pengguna', icon: <Users size={18} />, page: User },
  { path: '/role', label: 'Role', icon: <ShieldCheck size={18} />, page: Role },
  { path: '/permission', label: 'Fitur', icon: <Lock size={18} />, page: Permission },
  { path: '/role-permission', label: 'Matriks akses', icon: <Grid3x3 size={18} />, page: RolePermission },
  { path: '/user-access-mapping', label: 'Akses pengguna', icon: <KeyRound size={18} />, page: UserAccessMapping },
  { path: '/user-access-domain', label: 'Batasan bidang', icon: <Filter size={18} />, page: UserAccessDomain },
  { path: '/user-assignment', label: 'Penempatan kerja', icon: <Database size={18} />, page: UserAssignment },
  { path: '/user-group', label: 'Kelompok pengguna', icon: <Database size={18} />, page: UserGroup },
  { path: '/user-group-member', label: 'Anggota kelompok', icon: <Database size={18} />, page: UserGroupMember },
  { path: '/access-review', label: 'Tinjauan akses', icon: <ClipboardList size={18} />, page: AccessReview },
  { path: '/access-review-item', label: 'Butir tinjauan', icon: <ListChecks size={18} />, page: AccessReviewItem },
  { path: '/checklist-template', label: 'Template checklist', icon: <LayoutTemplate size={18} />, page: ChecklistTemplate },
  { path: '/template-version', label: 'Versi template', icon: <FileText size={18} />, page: TemplateVersion },
  { path: '/template-assignment', label: 'Jadwal template', icon: <Database size={18} />, page: TemplateAssignment },
  { path: '/template-assignment-target', label: 'Lokasi jadwal', icon: <Database size={18} />, page: TemplateAssignmentTarget },
  { path: '/template-assignment-assignee', label: 'Petugas jadwal', icon: <Database size={18} />, page: TemplateAssignmentAssignee },
  { path: '/checklist', label: 'Checklist', icon: <ClipboardCheck size={18} />, page: Checklist },
  { path: '/status-history', label: 'Riwayat status', icon: <History size={18} />, page: StatusHistory },
  { path: '/checklist-submission', label: 'Pengiriman', icon: <Send size={18} />, page: ChecklistSubmission },
  { path: '/checklist-answer', label: 'Jawaban', icon: <MessageSquareText size={18} />, page: ChecklistAnswer },
  { path: '/checklist-attachment', label: 'Foto dan file', icon: <Image size={18} />, page: ChecklistAttachment },
  { path: '/digital-signature', label: 'Tanda tangan', icon: <Signature size={18} />, page: DigitalSignature },
  { path: '/verification', label: 'Hasil pemeriksaan', icon: <BadgeCheck size={18} />, page: Verification },
  { path: '/notification-rule', label: 'Aturan notifikasi', icon: <Database size={18} />, page: NotificationRule },
  { path: '/notification', label: 'Notifikasi', icon: <Database size={18} />, page: Notification },
  { path: '/app-configuration', label: 'Konfigurasi aplikasi', icon: <Database size={18} />, page: AppConfiguration },
  { path: '/audit-log', label: 'Catatan audit', icon: <ScrollText size={18} />, page: AuditLog },
];
