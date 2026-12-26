/**
 * JAHRA Talent Management Platform — TypeScript types, from the neudela-fe/v1 spec
 * (`app.schemas`, aligned with the OAS). Optional unless the OAS / backend requires it.
 */

export interface DepartmentRef {
  id: string;
  href?: string;
  name?: string;
  '@referredType'?: string;
}

export interface MenuRef {
  id: string;
  href?: string;
  name?: string;
  '@referredType'?: string;
}

export interface RoleRef {
  id: string;
  href?: string;
  name?: string;
  '@referredType'?: string;
}

export interface AppUserRef {
  id: string;
  href?: string;
  name?: string;
  '@referredType'?: string;
}

export interface ClientCompanyRef {
  id: string;
  href?: string;
  name?: string;
  '@referredType'?: string;
}

export interface ClientRegistrationRef {
  id: string;
  href?: string;
  name?: string;
  '@referredType'?: string;
}

export interface TalentProfileRef {
  id: string;
  href?: string;
  name?: string;
  '@referredType'?: string;
}

export interface HireRequestRef {
  id: string;
  href?: string;
  name?: string;
  '@referredType'?: string;
}

export interface WorkShiftRef {
  id: string;
  href?: string;
  name?: string;
  '@referredType'?: string;
}

export interface ClientTalentAssignmentRef {
  id: string;
  href?: string;
  name?: string;
  '@referredType'?: string;
}

export interface EmployeeRequestRef {
  id: string;
  href?: string;
  name?: string;
  '@referredType'?: string;
}

export interface RoleMenuPermissionButton {
  id?: string;
  href?: string;
  action?: string;
}

export interface TalentProfileSkill {
  id?: string;
  href?: string;
  name?: string;
}

export interface TalentProfileExperience {
  id?: string;
  href?: string;
  company?: string;
  position?: string;
  duration?: string;
  description?: string;
}

export interface TalentProfileEducation {
  id?: string;
  href?: string;
  institution?: string;
  major?: string;
  graduationYear?: number;
}

export interface TalentProfilePortfolioLink {
  id?: string;
  href?: string;
  title?: string;
  url?: string;
}

export interface WorkShiftWorkDay {
  id?: string;
  href?: string;
  day?: 'monday' | 'tuesday' | 'wednesday' | 'thursday' | 'friday' | 'saturday' | 'sunday';
}

export interface AuditLogChange {
  id?: string;
  href?: string;
  attribute?: string;
  oldValue?: string;
  newValue?: string;
}

export interface Department {
  id: string;
  href?: string;
  name?: string;
}

/** Create body (FVO): id, href and server-managed dates are never sent. */
export interface Department_FVO {
  name: string;
}

/** Update body (MVO). */
export interface Department_MVO {
  name?: string;
}

export interface AppUser {
  id: string;
  href?: string;
  name?: string;
  email?: string;
  phone?: string;
  photo?: string;
  position?: string;
  registeredBy?: 'admin' | 'self';
  status?: 'pending_verification' | 'active' | 'inactive';
  statusReason?: string;
  department?: DepartmentRef;
}

/** Create body (FVO): id, href and server-managed dates are never sent. */
export interface AppUser_FVO {
  name: string;
  email: string;
  phone?: string;
  position?: string;
  department?: DepartmentRef;
}

/** Update body (MVO). */
export interface AppUser_MVO {
  name?: string;
  email?: string;
  phone?: string;
  position?: string;
  department?: DepartmentRef;
}

export interface Role {
  id: string;
  href?: string;
  name?: string;
  description?: string;
  dataScope?: 'own' | 'scoped' | 'all';
  status?: 'active' | 'inactive';
}

/** Create body (FVO): id, href and server-managed dates are never sent. */
export interface Role_FVO {
  name: string;
  description?: string;
  dataScope: 'own' | 'scoped' | 'all';
}

/** Update body (MVO). */
export interface Role_MVO {
  name?: string;
  description?: string;
  dataScope?: 'own' | 'scoped' | 'all';
}

export interface Menu {
  id: string;
  href?: string;
  name?: string;
  module?: 'employee' | 'admin' | 'client' | 'shared';
  icon?: string;
  route?: string;
  displayOrder?: number;
  isActive?: boolean;
  parent?: MenuRef;
}

export interface RoleMenuPermission {
  id: string;
  href?: string;
  canCreate?: boolean;
  canRead?: boolean;
  canUpdate?: boolean;
  canDelete?: boolean;
  canApprove?: boolean;
  canExport?: boolean;
  role?: RoleRef;
  menu?: MenuRef;
  button?: RoleMenuPermissionButton[];
}

/** Create body (FVO): id, href and server-managed dates are never sent. */
export interface RoleMenuPermission_FVO {
  canCreate?: boolean;
  canRead?: boolean;
  canUpdate?: boolean;
  canDelete?: boolean;
  canApprove?: boolean;
  canExport?: boolean;
  role: RoleRef;
  menu: MenuRef;
  button?: RoleMenuPermissionButton[];
}

/** Update body (MVO). */
export interface RoleMenuPermission_MVO {
  canCreate?: boolean;
  canRead?: boolean;
  canUpdate?: boolean;
  canDelete?: boolean;
  canApprove?: boolean;
  canExport?: boolean;
  role?: RoleRef;
  menu?: MenuRef;
  button?: RoleMenuPermissionButton[];
}

export interface UserRole {
  id: string;
  href?: string;
  scopeType?: 'all_data' | 'one_client';
  startDate?: string;
  endDate?: string;
  user?: AppUserRef;
  role?: RoleRef;
  client?: ClientCompanyRef;
}

/** Create body (FVO): id, href and server-managed dates are never sent. */
export interface UserRole_FVO {
  scopeType: 'all_data' | 'one_client';
  startDate: string;
  endDate?: string;
  user: AppUserRef;
  role: RoleRef;
  client?: ClientCompanyRef;
}

/** Update body (MVO). */
export interface UserRole_MVO {
  scopeType?: 'all_data' | 'one_client';
  startDate?: string;
  endDate?: string;
  user?: AppUserRef;
  role?: RoleRef;
  client?: ClientCompanyRef;
}

export interface ClientRegistration {
  id: string;
  href?: string;
  name?: string;
  picName?: string;
  email?: string;
  phone?: string;
  address?: string;
  documentProof?: string;
  status?: 'pending' | 'approved' | 'rejected';
  validatedAt?: string;
  rejectedReason?: string;
  validatedBy?: AppUserRef;
}

/** Create body (FVO): id, href and server-managed dates are never sent. */
export interface ClientRegistration_FVO {
  name: string;
  picName?: string;
  email: string;
  phone: string;
  address: string;
}

/** Update body (MVO). */
export interface ClientRegistration_MVO {
  name?: string;
  picName?: string;
  email?: string;
  phone?: string;
  address?: string;
}

export interface ClientCompany {
  id: string;
  href?: string;
  name?: string;
  kind?: 'company' | 'talent_pool';
  address?: string;
  phone?: string;
  email?: string;
  status?: 'active' | 'inactive';
  pic?: AppUserRef;
  registration?: ClientRegistrationRef;
}

/** Create body (FVO): id, href and server-managed dates are never sent. */
export interface ClientCompany_FVO {
  name: string;
  address?: string;
  phone?: string;
  email?: string;
  pic?: AppUserRef;
  registration?: ClientRegistrationRef;
}

/** Update body (MVO). */
export interface ClientCompany_MVO {
  name?: string;
  address?: string;
  phone?: string;
  email?: string;
  pic?: AppUserRef;
  registration?: ClientRegistrationRef;
}

export interface TalentProfile {
  id: string;
  href?: string;
  name?: string;
  photo?: string;
  bio?: string;
  city?: string;
  specialization?: string;
  lastEducation?: 'sma_smk' | 'diploma' | 's1' | 's2' | 's3';
  yearsOfExperience?: number;
  publicContact?: string;
  portfolioFile?: string;
  profileCompleteness?: number;
  status?: 'draft' | 'open_to_work' | 'recruited' | 'ended';
  recruitedAt?: string;
  user?: AppUserRef;
  department?: DepartmentRef;
  visibleTo?: ClientCompanyRef;
  skill?: TalentProfileSkill[];
  experience?: TalentProfileExperience[];
  education?: TalentProfileEducation[];
  portfolioLink?: TalentProfilePortfolioLink[];
}

/** Create body (FVO): id, href and server-managed dates are never sent. */
export interface TalentProfile_FVO {
  name: string;
  bio?: string;
  city?: string;
  specialization?: string;
  lastEducation?: 'sma_smk' | 'diploma' | 's1' | 's2' | 's3';
  yearsOfExperience?: number;
  publicContact?: string;
  profileCompleteness?: number;
  user?: AppUserRef;
  department?: DepartmentRef;
  skill?: TalentProfileSkill[];
  experience?: TalentProfileExperience[];
  education?: TalentProfileEducation[];
  portfolioLink?: TalentProfilePortfolioLink[];
}

/** Update body (MVO). */
export interface TalentProfile_MVO {
  name?: string;
  bio?: string;
  city?: string;
  specialization?: string;
  lastEducation?: 'sma_smk' | 'diploma' | 's1' | 's2' | 's3';
  yearsOfExperience?: number;
  publicContact?: string;
  profileCompleteness?: number;
  user?: AppUserRef;
  department?: DepartmentRef;
  skill?: TalentProfileSkill[];
  experience?: TalentProfileExperience[];
  education?: TalentProfileEducation[];
  portfolioLink?: TalentProfilePortfolioLink[];
}

export interface Favorite {
  id: string;
  href?: string;
  note?: string;
  talent?: TalentProfileRef;
  client?: ClientCompanyRef;
}

/** Create body (FVO): id, href and server-managed dates are never sent. */
export interface Favorite_FVO {
  note?: string;
  talent: TalentProfileRef;
  client: ClientCompanyRef;
}

/** Update body (MVO). */
export interface Favorite_MVO {
  note?: string;
  talent?: TalentProfileRef;
  client?: ClientCompanyRef;
}

export interface HireRequest {
  id: string;
  href?: string;
  name?: string;
  notes?: string;
  proposedDuration?: string;
  status?: 'pending' | 'approved' | 'rejected';
  approvedAt?: string;
  rejectedReason?: string;
  talent?: TalentProfileRef;
  client?: ClientCompanyRef;
  approvedBy?: AppUserRef;
}

/** Create body (FVO): id, href and server-managed dates are never sent. */
export interface HireRequest_FVO {
  notes: string;
  proposedDuration: string;
  talent: TalentProfileRef;
  client: ClientCompanyRef;
}

export interface ClientTalentAssignment {
  id: string;
  href?: string;
  name?: string;
  position?: string;
  contractType?: 'kontrak';
  startDate?: string;
  endDate?: string;
  overtimeRoundingMinutes?: number;
  status?: 'active' | 'ended';
  endedAt?: string;
  client?: ClientCompanyRef;
  talent?: AppUserRef;
  hireRequest?: HireRequestRef;
  approvedBy?: AppUserRef;
}

/** Create body (FVO): id, href and server-managed dates are never sent. */
export interface ClientTalentAssignment_FVO {
  name: string;
  position?: string;
  contractType: 'kontrak';
  startDate: string;
  endDate: string;
  overtimeRoundingMinutes?: number;
  client: ClientCompanyRef;
  talent: AppUserRef;
  hireRequest?: HireRequestRef;
  approvedBy?: AppUserRef;
}

/** Update body (MVO). */
export interface ClientTalentAssignment_MVO {
  name?: string;
  position?: string;
  contractType?: 'kontrak';
  startDate?: string;
  endDate?: string;
  overtimeRoundingMinutes?: number;
  client?: ClientCompanyRef;
  talent?: AppUserRef;
  hireRequest?: HireRequestRef;
  approvedBy?: AppUserRef;
}

export interface WorkShift {
  id: string;
  href?: string;
  name?: string;
  startTime?: string;
  endTime?: string;
  earlyCheckInMinutes?: number;
  lateToleranceMinutes?: number;
  status?: 'active' | 'inactive';
  workDay: WorkShiftWorkDay[];
}

/** Create body (FVO): id, href and server-managed dates are never sent. */
export interface WorkShift_FVO {
  name: string;
  startTime: string;
  endTime: string;
  earlyCheckInMinutes: number;
  lateToleranceMinutes: number;
  workDay: WorkShiftWorkDay[];
}

/** Update body (MVO). */
export interface WorkShift_MVO {
  name?: string;
  startTime?: string;
  endTime?: string;
  earlyCheckInMinutes?: number;
  lateToleranceMinutes?: number;
  workDay?: WorkShiftWorkDay[];
}

export interface ShiftAssignment {
  id: string;
  href?: string;
  startDate?: string;
  endDate?: string;
  employee?: AppUserRef;
  workShift?: WorkShiftRef;
}

/** Create body (FVO): id, href and server-managed dates are never sent. */
export interface ShiftAssignment_FVO {
  startDate: string;
  endDate?: string;
  employee: AppUserRef;
  workShift: WorkShiftRef;
}

/** Update body (MVO). */
export interface ShiftAssignment_MVO {
  startDate?: string;
  endDate?: string;
  employee?: AppUserRef;
  workShift?: WorkShiftRef;
}

export interface Attendance {
  id: string;
  href?: string;
  workDate?: string;
  workType?: 'wfo' | 'wfh';
  checkInAt?: string;
  status?: 'present' | 'late' | 'absent';
  lateMinutes?: number;
  employee?: AppUserRef;
  assignment?: ClientTalentAssignmentRef;
  client?: ClientCompanyRef;
  correction?: EmployeeRequestRef;
}

/** Create body (FVO): id, href and server-managed dates are never sent. */
export interface Attendance_FVO {
  workDate: string;
  workType: 'wfo' | 'wfh';
  checkInAt: string;
  status: 'present' | 'late' | 'absent';
  lateMinutes?: number;
  employee?: AppUserRef;
  assignment?: ClientTalentAssignmentRef;
  client?: ClientCompanyRef;
  correction?: EmployeeRequestRef;
}

/** Update body (MVO). */
export interface Attendance_MVO {
  workDate?: string;
  workType?: 'wfo' | 'wfh';
  checkInAt?: string;
  status?: 'present' | 'late' | 'absent';
  lateMinutes?: number;
  employee?: AppUserRef;
  assignment?: ClientTalentAssignmentRef;
  client?: ClientCompanyRef;
  correction?: EmployeeRequestRef;
}

export interface LeaveQuota {
  id: string;
  href?: string;
  year?: number;
  quotaDays?: number;
  employee?: AppUserRef;
}

/** Create body (FVO): id, href and server-managed dates are never sent. */
export interface LeaveQuota_FVO {
  year: number;
  quotaDays: number;
  employee: AppUserRef;
}

/** Update body (MVO). */
export interface LeaveQuota_MVO {
  year?: number;
  quotaDays?: number;
  employee?: AppUserRef;
}

export interface EmployeeRequest {
  id: string;
  href?: string;
  name?: string;
  requestType?: 'leave' | 'permission' | 'sick' | 'travel' | 'overtime' | 'clock_in';
  startDate?: string;
  endDate?: string;
  startTime?: string;
  endTime?: string;
  clockInTime?: string;
  description?: string;
  totalDays?: number;
  totalHours?: number;
  document?: string;
  photo?: string;
  status?: 'pending' | 'approved' | 'rejected' | 'cancelled' | 'closed';
  decidedAt?: string;
  rejectedReason?: string;
  employee?: AppUserRef;
  approver?: AppUserRef;
  assignment?: ClientTalentAssignmentRef;
  client?: ClientCompanyRef;
  decidedBy?: AppUserRef;
}

/** Create body (FVO): id, href and server-managed dates are never sent. */
export interface EmployeeRequest_FVO {
  requestType: 'leave' | 'permission' | 'sick' | 'travel' | 'overtime' | 'clock_in';
  startDate: string;
  endDate?: string;
  startTime?: string;
  endTime?: string;
  clockInTime?: string;
  description: string;
  totalDays?: number;
  totalHours?: number;
  employee?: AppUserRef;
  approver?: AppUserRef;
  assignment?: ClientTalentAssignmentRef;
  client?: ClientCompanyRef;
}

/** Update body (MVO). */
export interface EmployeeRequest_MVO {
}

export interface RequestHistory {
  id: string;
  href?: string;
  fromStatus?: 'pending' | 'approved' | 'rejected' | 'cancelled' | 'closed';
  toStatus?: 'pending' | 'approved' | 'rejected' | 'cancelled' | 'closed';
  occurredAt?: string;
  reason?: string;
  request?: EmployeeRequestRef;
  actor?: AppUserRef;
}

export interface WeeklyReport {
  id: string;
  href?: string;
  weekStart?: string;
  activity?: string;
  achievement?: string;
  obstacle?: string;
  attachment?: string;
  employee?: AppUserRef;
  assignment?: ClientTalentAssignmentRef;
  client?: ClientCompanyRef;
}

/** Create body (FVO): id, href and server-managed dates are never sent. */
export interface WeeklyReport_FVO {
  weekStart: string;
  activity: string;
  achievement: string;
  obstacle?: string;
  employee?: AppUserRef;
  assignment?: ClientTalentAssignmentRef;
  client?: ClientCompanyRef;
}

/** Update body (MVO). */
export interface WeeklyReport_MVO {
  weekStart?: string;
  activity?: string;
  achievement?: string;
  obstacle?: string;
  employee?: AppUserRef;
  assignment?: ClientTalentAssignmentRef;
  client?: ClientCompanyRef;
}

export interface Assessment {
  id: string;
  href?: string;
  name?: string;
  startDate?: string;
  endDate?: string;
  workQuality?: number;
  speed?: number;
  comprehension?: number;
  toolMastery?: number;
  problemSolving?: number;
  technicalNote?: string;
  discipline?: number;
  communication?: number;
  teamwork?: number;
  ethics?: number;
  initiative?: number;
  nonTechnicalNote?: string;
  technicalAverage?: number;
  nonTechnicalAverage?: number;
  employee?: AppUserRef;
  assessor?: AppUserRef;
  assignment?: ClientTalentAssignmentRef;
  client?: ClientCompanyRef;
}

/** Create body (FVO): id, href and server-managed dates are never sent. */
export interface Assessment_FVO {
  name: string;
  startDate: string;
  endDate: string;
  workQuality: number;
  speed: number;
  comprehension: number;
  toolMastery: number;
  problemSolving: number;
  technicalNote?: string;
  discipline: number;
  communication: number;
  teamwork: number;
  ethics: number;
  initiative: number;
  nonTechnicalNote?: string;
  technicalAverage?: number;
  nonTechnicalAverage?: number;
  employee: AppUserRef;
  assessor?: AppUserRef;
  assignment?: ClientTalentAssignmentRef;
  client?: ClientCompanyRef;
}

/** Update body (MVO). */
export interface Assessment_MVO {
  name?: string;
  startDate?: string;
  endDate?: string;
  workQuality?: number;
  speed?: number;
  comprehension?: number;
  toolMastery?: number;
  problemSolving?: number;
  technicalNote?: string;
  discipline?: number;
  communication?: number;
  teamwork?: number;
  ethics?: number;
  initiative?: number;
  nonTechnicalNote?: string;
  technicalAverage?: number;
  nonTechnicalAverage?: number;
  employee?: AppUserRef;
  assessor?: AppUserRef;
  assignment?: ClientTalentAssignmentRef;
  client?: ClientCompanyRef;
}

export interface CalendarEvent {
  id: string;
  href?: string;
  name?: string;
  eventType?: 'event' | 'company_holiday' | 'national_holiday';
  startDate?: string;
  endDate?: string;
  description?: string;
}

/** Create body (FVO): id, href and server-managed dates are never sent. */
export interface CalendarEvent_FVO {
  name: string;
  eventType: 'event' | 'company_holiday' | 'national_holiday';
  startDate: string;
  endDate?: string;
  description?: string;
}

/** Update body (MVO). */
export interface CalendarEvent_MVO {
  name?: string;
  eventType?: 'event' | 'company_holiday' | 'national_holiday';
  startDate?: string;
  endDate?: string;
  description?: string;
}

export interface Notification {
  id: string;
  href?: string;
  name?: string;
  message?: string;
  category?: 'approval' | 'hiring' | 'client_registration' | 'assignment' | 'calendar';
  emailedAt?: string;
  status?: 'unread' | 'read';
  readAt?: string;
  recipient?: AppUserRef;
}

export interface ExportJob {
  id: string;
  href?: string;
  dataset?: 'dashboard' | 'attendance' | 'overtime' | 'travel' | 'leave' | 'weekly_report' | 'request';
  startDate?: string;
  endDate?: string;
  status?: 'queued' | 'processing' | 'ready' | 'failed';
  fileName?: string;
  fileUrl?: string;
  finishedAt?: string;
  client?: ClientCompanyRef;
}

/** Create body (FVO): id, href and server-managed dates are never sent. */
export interface ExportJob_FVO {
  dataset: 'dashboard' | 'attendance' | 'overtime' | 'travel' | 'leave' | 'weekly_report' | 'request';
  startDate: string;
  endDate: string;
  client?: ClientCompanyRef;
}

export interface AuditLog {
  id: string;
  href?: string;
  occurredAt?: string;
  action?: 'create' | 'update' | 'delete' | 'resetPassword' | 'deactivate' | 'activate' | 'approve' | 'reject' | 'openToWork' | 'closeToWork' | 'recruit' | 'endContract' | 'reopen' | 'end' | 'addDay' | 'change' | 'correct' | 'cancel' | 'close' | 'revoke' | 'markRead' | 'retry';
  objectType?: 'department' | 'user' | 'role' | 'menu' | 'roleMenuPermission' | 'userRole' | 'clientRegistration' | 'clientCompany' | 'talentProfile' | 'favorite' | 'hireRequest' | 'clientTalentAssignment' | 'workShift' | 'shiftAssignment' | 'attendance' | 'leaveQuota' | 'request' | 'requestHistory' | 'weeklyReport' | 'assessment' | 'calendarEvent' | 'notification' | 'exportJob';
  objectName?: string;
  reason?: string;
  actor?: AppUserRef;
  change?: AuditLogChange[];
}
