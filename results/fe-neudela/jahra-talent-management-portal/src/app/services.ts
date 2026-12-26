// Resource collections of this app's API (paths under TMF_BASE, src/app/env.ts).
import { resourceService } from '../service/resource';
import type { AppUser, AppUser_FVO, AppUser_MVO, Assessment, Assessment_FVO, Assessment_MVO, Attendance, Attendance_FVO, Attendance_MVO, AuditLog, CalendarEvent, CalendarEvent_FVO, CalendarEvent_MVO, ClientCompany, ClientCompany_FVO, ClientCompany_MVO, ClientRegistration, ClientRegistration_FVO, ClientRegistration_MVO, ClientTalentAssignment, ClientTalentAssignment_FVO, ClientTalentAssignment_MVO, Department, Department_FVO, Department_MVO, EmployeeRequest, EmployeeRequest_FVO, EmployeeRequest_MVO, ExportJob, ExportJob_FVO, Favorite, Favorite_FVO, Favorite_MVO, HireRequest, HireRequest_FVO, LeaveQuota, LeaveQuota_FVO, LeaveQuota_MVO, Menu, Notification, RequestHistory, Role, Role_FVO, Role_MVO, RoleMenuPermission, RoleMenuPermission_FVO, RoleMenuPermission_MVO, ShiftAssignment, ShiftAssignment_FVO, ShiftAssignment_MVO, TalentProfile, TalentProfile_FVO, TalentProfile_MVO, UserRole, UserRole_FVO, UserRole_MVO, WeeklyReport, WeeklyReport_FVO, WeeklyReport_MVO, WorkShift, WorkShift_FVO, WorkShift_MVO } from '../types';

export const departmentService = resourceService<Department, Department_FVO, Department_MVO>('/department');
export const userService = resourceService<AppUser, AppUser_FVO, AppUser_MVO>('/user');
export const roleService = resourceService<Role, Role_FVO, Role_MVO>('/role');
export const menuService = resourceService<Menu>('/menu');
export const roleMenuPermissionService = resourceService<RoleMenuPermission, RoleMenuPermission_FVO, RoleMenuPermission_MVO>('/roleMenuPermission');
export const userRoleService = resourceService<UserRole, UserRole_FVO, UserRole_MVO>('/userRole');
export const clientRegistrationService = resourceService<ClientRegistration, ClientRegistration_FVO, ClientRegistration_MVO>('/clientRegistration');
export const clientCompanyService = resourceService<ClientCompany, ClientCompany_FVO, ClientCompany_MVO>('/clientCompany');
export const talentProfileService = resourceService<TalentProfile, TalentProfile_FVO, TalentProfile_MVO>('/talentProfile');
export const favoriteService = resourceService<Favorite, Favorite_FVO, Favorite_MVO>('/favorite');
export const hireRequestService = resourceService<HireRequest, HireRequest_FVO>('/hireRequest');
export const clientTalentAssignmentService = resourceService<ClientTalentAssignment, ClientTalentAssignment_FVO, ClientTalentAssignment_MVO>('/clientTalentAssignment');
export const workShiftService = resourceService<WorkShift, WorkShift_FVO, WorkShift_MVO>('/workShift');
export const shiftAssignmentService = resourceService<ShiftAssignment, ShiftAssignment_FVO, ShiftAssignment_MVO>('/shiftAssignment');
export const attendanceService = resourceService<Attendance, Attendance_FVO, Attendance_MVO>('/attendance');
export const leaveQuotaService = resourceService<LeaveQuota, LeaveQuota_FVO, LeaveQuota_MVO>('/leaveQuota');
export const requestService = resourceService<EmployeeRequest, EmployeeRequest_FVO, EmployeeRequest_MVO>('/request');
export const requestHistoryService = resourceService<RequestHistory>('/requestHistory');
export const weeklyReportService = resourceService<WeeklyReport, WeeklyReport_FVO, WeeklyReport_MVO>('/weeklyReport');
export const assessmentService = resourceService<Assessment, Assessment_FVO, Assessment_MVO>('/assessment');
export const calendarEventService = resourceService<CalendarEvent, CalendarEvent_FVO, CalendarEvent_MVO>('/calendarEvent');
export const notificationService = resourceService<Notification>('/notification');
export const exportJobService = resourceService<ExportJob, ExportJob_FVO>('/exportJob');
export const auditLogService = resourceService<AuditLog>('/auditLog');
