/**
 * Checklist Operasional — TypeScript types, from the neudela-fe/v1 spec
 * (`app.schemas`, aligned with the OAS). Optional unless the OAS / backend requires it.
 */

export interface OperationalDomainRef {
  id: string;
  href?: string;
  name?: string;
  '@referredType'?: string;
}

export interface BuildingRef {
  id: string;
  href?: string;
  name?: string;
  '@referredType'?: string;
}

export interface FloorRef {
  id: string;
  href?: string;
  name?: string;
  '@referredType'?: string;
}

export interface DivisionRef {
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

export interface PermissionRef {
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

export interface DivisionBuildingRef {
  id: string;
  href?: string;
  name?: string;
  '@referredType'?: string;
}

export interface UserAccessMappingRef {
  id: string;
  href?: string;
  name?: string;
  '@referredType'?: string;
}

export interface AreaRef {
  id: string;
  href?: string;
  name?: string;
  '@referredType'?: string;
}

export interface UserGroupRef {
  id: string;
  href?: string;
  name?: string;
  '@referredType'?: string;
}

export interface AccessReviewRef {
  id: string;
  href?: string;
  name?: string;
  '@referredType'?: string;
}

export interface ChecklistTemplateRef {
  id: string;
  href?: string;
  name?: string;
  '@referredType'?: string;
}

export interface FormTypeRef {
  id: string;
  href?: string;
  name?: string;
  '@referredType'?: string;
}

export interface WorkTypeRef {
  id: string;
  href?: string;
  name?: string;
  '@referredType'?: string;
}

export interface TemplateAssignmentRef {
  id: string;
  href?: string;
  name?: string;
  '@referredType'?: string;
}

export interface TemplateVersionRef {
  id: string;
  href?: string;
  name?: string;
  '@referredType'?: string;
}

export interface ChecklistInstanceRef {
  id: string;
  href?: string;
  name?: string;
  '@referredType'?: string;
}

export interface ChecklistSubmissionRef {
  id: string;
  href?: string;
  name?: string;
  '@referredType'?: string;
}

export interface ChecklistAnswerRef {
  id: string;
  href?: string;
  name?: string;
  '@referredType'?: string;
}

export interface NotificationRuleRef {
  id: string;
  href?: string;
  name?: string;
  '@referredType'?: string;
}

export interface RolePermissionButton {
  id?: string;
  href?: string;
  action?: string;
}

export interface AccessReviewItemIndicator {
  id?: string;
  href?: string;
  note?: string;
  code?: 'no_active_assignment' | 'all_data_scope' | 'executor_and_verifier' | 'role_not_relevant' | 'no_login_activity';
}

export interface TemplateVersionSection {
  id?: string;
  href?: string;
  code?: string;
  name?: string;
  description?: string;
}

export interface TemplateVersionField {
  id?: string;
  href?: string;
  code?: string;
  sectionCode?: string;
  label?: string;
  content?: string;
  placeholder?: string;
  defaultValue?: string;
  minValue?: string;
  maxValue?: string;
  unit?: string;
  format?: string;
  type?: 'short_text' | 'long_text' | 'number' | 'decimal' | 'date' | 'time' | 'date_time' | 'single_select' | 'multi_select' | 'radio_button' | 'checkbox' | 'yes_no' | 'pass_fail' | 'rating' | 'photo_upload' | 'file_attachment' | 'digital_signature' | 'instruction' | 'section_header' | 'static_information';
  required?: boolean;
  decimalPlaces?: number;
  minFiles?: number;
  maxFiles?: number;
  maxFileSizeKb?: number;
  photoStage?: 'before' | 'after';
}

export interface TemplateVersionOption {
  id?: string;
  href?: string;
  fieldCode?: string;
  value?: string;
  label?: string;
}

export interface TemplateVersionAllowedFileType {
  id?: string;
  href?: string;
  fieldCode?: string;
  mimeType?: string;
}

export interface TemplateVersionRule {
  id?: string;
  href?: string;
  code?: string;
  targetFieldCode?: string;
  targetSectionCode?: string;
  action?: 'show' | 'hide' | 'require';
  conjunction?: 'and' | 'or';
}

export interface TemplateVersionCondition {
  id?: string;
  href?: string;
  ruleCode?: string;
  triggerFieldCode?: string;
  value?: string;
  valueTo?: string;
  operator?: 'equals' | 'not_equals' | 'checked' | 'unchecked' | 'contains' | 'not_contains' | 'less_than' | 'greater_than' | 'in_range' | 'out_of_range' | 'before' | 'after' | 'filled' | 'empty';
}

export interface TemplateAssignmentWeekday {
  id?: string;
  href?: string;
  day?: 'monday' | 'tuesday' | 'wednesday' | 'thursday' | 'friday' | 'saturday' | 'sunday';
}

export interface TemplateAssignmentTimeSlot {
  id?: string;
  href?: string;
  name?: string;
  availableTime?: string;
  dueTime?: string;
  cutoffTime?: string;
}

export interface ChecklistAnswerSelectedOption {
  id?: string;
  href?: string;
  value?: string;
}

export interface VerificationFlaggedField {
  id?: string;
  href?: string;
  fieldCode?: string;
  note?: string;
}

export interface NotificationRuleRecipientType {
  id?: string;
  href?: string;
  type?: 'executor' | 'previous_executor' | 'verifier' | 'supervisor';
}

export interface AuditLogChange {
  id?: string;
  href?: string;
  attribute?: string;
  oldValue?: string;
  newValue?: string;
}

export interface OperationalDomain {
  id: string;
  href?: string;
  name?: string;
  description?: string;
  executorTitle?: string;
  status?: 'active' | 'inactive';
  statusReason?: string;
}

/** Create body (FVO): id, href and server-managed dates are never sent. */
export interface OperationalDomain_FVO {
  name: string;
  description?: string;
  executorTitle: string;
}

/** Update body (MVO). */
export interface OperationalDomain_MVO {
  name?: string;
  description?: string;
  executorTitle?: string;
}

export interface FormType {
  id: string;
  href?: string;
  name?: string;
  description?: string;
  status?: 'active' | 'inactive';
  statusReason?: string;
}

/** Create body (FVO): id, href and server-managed dates are never sent. */
export interface FormType_FVO {
  name: string;
  description?: string;
}

/** Update body (MVO). */
export interface FormType_MVO {
  name?: string;
  description?: string;
}

export interface WorkType {
  id: string;
  href?: string;
  name?: string;
  description?: string;
  status?: 'active' | 'inactive';
  statusReason?: string;
  operationalDomain?: OperationalDomainRef;
}

/** Create body (FVO): id, href and server-managed dates are never sent. */
export interface WorkType_FVO {
  name: string;
  description?: string;
  operationalDomain: OperationalDomainRef;
}

/** Update body (MVO). */
export interface WorkType_MVO {
  name?: string;
  description?: string;
  operationalDomain?: OperationalDomainRef;
}

export interface Division {
  id: string;
  href?: string;
  code?: string;
  name?: string;
  description?: string;
  status?: 'active' | 'inactive';
  statusReason?: string;
}

/** Create body (FVO): id, href and server-managed dates are never sent. */
export interface Division_FVO {
  code: string;
  name: string;
  description?: string;
}

/** Update body (MVO). */
export interface Division_MVO {
  code?: string;
  name?: string;
  description?: string;
}

export interface Building {
  id: string;
  href?: string;
  code?: string;
  name?: string;
  address?: string;
  timeZone?: 'Asia/Jakarta' | 'Asia/Makassar' | 'Asia/Jayapura';
  status?: 'active' | 'inactive';
  statusReason?: string;
}

/** Create body (FVO): id, href and server-managed dates are never sent. */
export interface Building_FVO {
  code: string;
  name: string;
  address?: string;
  timeZone: 'Asia/Jakarta' | 'Asia/Makassar' | 'Asia/Jayapura';
}

/** Update body (MVO). */
export interface Building_MVO {
  code?: string;
  name?: string;
  address?: string;
  timeZone?: 'Asia/Jakarta' | 'Asia/Makassar' | 'Asia/Jayapura';
}

export interface Floor {
  id: string;
  href?: string;
  name?: string;
  sequence?: number;
  status?: 'active' | 'inactive';
  statusReason?: string;
  building?: BuildingRef;
}

/** Create body (FVO): id, href and server-managed dates are never sent. */
export interface Floor_FVO {
  name: string;
  sequence: number;
  building: BuildingRef;
}

/** Update body (MVO). */
export interface Floor_MVO {
  name?: string;
  sequence?: number;
  building?: BuildingRef;
}

export interface Area {
  id: string;
  href?: string;
  name?: string;
  description?: string;
  status?: 'active' | 'inactive';
  statusReason?: string;
  floor?: FloorRef;
}

/** Create body (FVO): id, href and server-managed dates are never sent. */
export interface Area_FVO {
  name: string;
  description?: string;
  floor: FloorRef;
}

/** Update body (MVO). */
export interface Area_MVO {
  name?: string;
  description?: string;
  floor?: FloorRef;
}

export interface DivisionBuilding {
  id: string;
  href?: string;
  name?: string;
  startDate?: string;
  endDate?: string;
  division?: DivisionRef;
  building?: BuildingRef;
}

/** Create body (FVO): id, href and server-managed dates are never sent. */
export interface DivisionBuilding_FVO {
  name: string;
  startDate: string;
  endDate?: string;
  division: DivisionRef;
  building: BuildingRef;
}

/** Update body (MVO). */
export interface DivisionBuilding_MVO {
  name?: string;
  startDate?: string;
  endDate?: string;
  division?: DivisionRef;
  building?: BuildingRef;
}

export interface AppUser {
  id: string;
  href?: string;
  name?: string;
  employeeNumber?: string;
  loginName?: string;
  email?: string;
  photo?: string;
  phone?: string;
  status?: 'active' | 'inactive';
  statusReason?: string;
}

/** Create body (FVO): id, href and server-managed dates are never sent. */
export interface AppUser_FVO {
  name: string;
  employeeNumber: string;
  loginName: string;
  email?: string;
  phone?: string;
}

/** Update body (MVO). */
export interface AppUser_MVO {
  name?: string;
  employeeNumber?: string;
  loginName?: string;
  email?: string;
  phone?: string;
}

export interface Role {
  id: string;
  href?: string;
  name?: string;
  description?: string;
  dataScope?: 'own' | 'scoped' | 'all';
  status?: 'active' | 'inactive';
  statusReason?: string;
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

export interface Permission {
  id: string;
  href?: string;
  name?: string;
  module?: 'dashboard' | 'user' | 'access' | 'organization' | 'template' | 'checklist' | 'verification' | 'report' | 'notification' | 'audit';
}

export interface RolePermission {
  id: string;
  href?: string;
  canCreate?: boolean;
  canRead?: boolean;
  canUpdate?: boolean;
  canDelete?: boolean;
  canApprove?: boolean;
  canExport?: boolean;
  role?: RoleRef;
  permission?: PermissionRef;
  button?: RolePermissionButton[];
}

/** Create body (FVO): id, href and server-managed dates are never sent. */
export interface RolePermission_FVO {
  canCreate?: boolean;
  canRead?: boolean;
  canUpdate?: boolean;
  canDelete?: boolean;
  canApprove?: boolean;
  canExport?: boolean;
  role: RoleRef;
  permission: PermissionRef;
  button?: RolePermissionButton[];
}

/** Update body (MVO). */
export interface RolePermission_MVO {
  canCreate?: boolean;
  canRead?: boolean;
  canUpdate?: boolean;
  canDelete?: boolean;
  canApprove?: boolean;
  canExport?: boolean;
  role?: RoleRef;
  permission?: PermissionRef;
  button?: RolePermissionButton[];
}

export interface UserAccessMapping {
  id: string;
  href?: string;
  name?: string;
  scopeType?: 'division_building' | 'division_all_buildings' | 'building_all_divisions' | 'all_data';
  startDate?: string;
  endDate?: string;
  reason?: string;
  user?: AppUserRef;
  role?: RoleRef;
  divisionBuilding?: DivisionBuildingRef;
  division?: DivisionRef;
  building?: BuildingRef;
}

/** Create body (FVO): id, href and server-managed dates are never sent. */
export interface UserAccessMapping_FVO {
  scopeType: 'division_building' | 'division_all_buildings' | 'building_all_divisions' | 'all_data';
  startDate: string;
  endDate?: string;
  reason?: string;
  user: AppUserRef;
  role: RoleRef;
  divisionBuilding?: DivisionBuildingRef;
  division?: DivisionRef;
  building?: BuildingRef;
}

/** Update body (MVO). */
export interface UserAccessMapping_MVO {
  scopeType?: 'division_building' | 'division_all_buildings' | 'building_all_divisions' | 'all_data';
  startDate?: string;
  endDate?: string;
  reason?: string;
  user?: AppUserRef;
  role?: RoleRef;
  divisionBuilding?: DivisionBuildingRef;
  division?: DivisionRef;
  building?: BuildingRef;
}

export interface UserAccessDomain {
  id: string;
  href?: string;
  note?: string;
  userAccessMapping?: UserAccessMappingRef;
  operationalDomain?: OperationalDomainRef;
}

/** Create body (FVO): id, href and server-managed dates are never sent. */
export interface UserAccessDomain_FVO {
  note?: string;
  userAccessMapping: UserAccessMappingRef;
  operationalDomain: OperationalDomainRef;
}

/** Update body (MVO). */
export interface UserAccessDomain_MVO {
  note?: string;
  userAccessMapping?: UserAccessMappingRef;
  operationalDomain?: OperationalDomainRef;
}

export interface UserAssignment {
  id: string;
  href?: string;
  startDate?: string;
  endDate?: string;
  user?: AppUserRef;
  operationalDomain?: OperationalDomainRef;
  divisionBuilding?: DivisionBuildingRef;
  floor?: FloorRef;
  area?: AreaRef;
}

/** Create body (FVO): id, href and server-managed dates are never sent. */
export interface UserAssignment_FVO {
  startDate: string;
  endDate?: string;
  user: AppUserRef;
  operationalDomain: OperationalDomainRef;
  divisionBuilding: DivisionBuildingRef;
  floor?: FloorRef;
  area?: AreaRef;
}

/** Update body (MVO). */
export interface UserAssignment_MVO {
  startDate?: string;
  endDate?: string;
  user?: AppUserRef;
  operationalDomain?: OperationalDomainRef;
  divisionBuilding?: DivisionBuildingRef;
  floor?: FloorRef;
  area?: AreaRef;
}

export interface UserGroup {
  id: string;
  href?: string;
  name?: string;
  status?: 'active' | 'inactive';
  statusReason?: string;
  divisionBuilding?: DivisionBuildingRef;
}

/** Create body (FVO): id, href and server-managed dates are never sent. */
export interface UserGroup_FVO {
  name: string;
  divisionBuilding: DivisionBuildingRef;
}

/** Update body (MVO). */
export interface UserGroup_MVO {
  name?: string;
  divisionBuilding?: DivisionBuildingRef;
}

export interface UserGroupMember {
  id: string;
  href?: string;
  startDate?: string;
  endDate?: string;
  userGroup?: UserGroupRef;
  user?: AppUserRef;
}

/** Create body (FVO): id, href and server-managed dates are never sent. */
export interface UserGroupMember_FVO {
  startDate: string;
  endDate?: string;
  userGroup: UserGroupRef;
  user: AppUserRef;
}

/** Update body (MVO). */
export interface UserGroupMember_MVO {
  startDate?: string;
  endDate?: string;
  userGroup?: UserGroupRef;
  user?: AppUserRef;
}

export interface AccessReview {
  id: string;
  href?: string;
  name?: string;
  dueDate?: string;
  status?: 'open' | 'closed';
  closedAt?: string;
  division?: DivisionRef;
  building?: BuildingRef;
  role?: RoleRef;
  reviewer?: AppUserRef;
  secondReviewer?: AppUserRef;
}

/** Create body (FVO): id, href and server-managed dates are never sent. */
export interface AccessReview_FVO {
  name: string;
  dueDate: string;
  division?: DivisionRef;
  building?: BuildingRef;
  role?: RoleRef;
  reviewer: AppUserRef;
  secondReviewer?: AppUserRef;
}

export interface AccessReviewItem {
  id: string;
  href?: string;
  userSnapshot?: string;
  roleSnapshot?: string;
  permissionSnapshot?: string;
  scopeSnapshot?: string;
  assignmentSnapshot?: string;
  decision?: 'not_reviewed' | 'appropriate' | 'needs_change' | 'needs_revoke';
  note?: string;
  decidedAt?: string;
  followUpStatus?: 'pending' | 'done' | 'not_executed';
  followUpNote?: string;
  accessReview?: AccessReviewRef;
  userAccessMapping?: UserAccessMappingRef;
  reviewer?: AppUserRef;
  indicator?: AccessReviewItemIndicator[];
}

export interface ChecklistTemplate {
  id: string;
  href?: string;
  name?: string;
  status?: 'new' | 'active' | 'inactive';
  statusReason?: string;
}

/** Create body (FVO): id, href and server-managed dates are never sent. */
export interface ChecklistTemplate_FVO {
  name: string;
}

/** Update body (MVO). */
export interface ChecklistTemplate_MVO {
  name?: string;
}

export interface TemplateVersion {
  id: string;
  href?: string;
  name?: string;
  versionNumber?: number;
  status?: 'Draft' | 'Published' | 'Superseded';
  description?: string;
  instruction?: string;
  verificationMode?: 'none' | 'single_level';
  finalRejectionEnabled?: boolean;
  draftAllowed?: boolean;
  adHocAllowed?: boolean;
  maxRevision?: number;
  defaultFrequency?: 'daily' | 'weekly' | 'monthly';
  changeNote?: string;
  publishedAt?: string;
  checklistTemplate?: ChecklistTemplateRef;
  formType?: FormTypeRef;
  workType?: WorkTypeRef;
  publishedBy?: AppUserRef;
  section?: TemplateVersionSection[];
  field?: TemplateVersionField[];
  option?: TemplateVersionOption[];
  allowedFileType?: TemplateVersionAllowedFileType[];
  rule?: TemplateVersionRule[];
  condition?: TemplateVersionCondition[];
}

/** Create body (FVO): id, href and server-managed dates are never sent. */
export interface TemplateVersion_FVO {
  name: string;
  description?: string;
  instruction?: string;
  verificationMode: 'none' | 'single_level';
  finalRejectionEnabled?: boolean;
  draftAllowed?: boolean;
  adHocAllowed?: boolean;
  maxRevision?: number;
  defaultFrequency?: 'daily' | 'weekly' | 'monthly';
  checklistTemplate: ChecklistTemplateRef;
  formType?: FormTypeRef;
  workType?: WorkTypeRef;
  section?: TemplateVersionSection[];
  field?: TemplateVersionField[];
  option?: TemplateVersionOption[];
  allowedFileType?: TemplateVersionAllowedFileType[];
  rule?: TemplateVersionRule[];
  condition?: TemplateVersionCondition[];
}

/** Update body (MVO). */
export interface TemplateVersion_MVO {
  name?: string;
  description?: string;
  instruction?: string;
  verificationMode?: 'none' | 'single_level';
  finalRejectionEnabled?: boolean;
  draftAllowed?: boolean;
  adHocAllowed?: boolean;
  maxRevision?: number;
  defaultFrequency?: 'daily' | 'weekly' | 'monthly';
  checklistTemplate?: ChecklistTemplateRef;
  formType?: FormTypeRef;
  workType?: WorkTypeRef;
  section?: TemplateVersionSection[];
  field?: TemplateVersionField[];
  option?: TemplateVersionOption[];
  allowedFileType?: TemplateVersionAllowedFileType[];
  rule?: TemplateVersionRule[];
  condition?: TemplateVersionCondition[];
}

export interface TemplateAssignment {
  id: string;
  href?: string;
  name?: string;
  frequency?: 'daily' | 'weekly' | 'monthly';
  dayOfMonth?: number;
  startDate?: string;
  endDate?: string;
  checklistTemplate?: ChecklistTemplateRef;
  divisionBuilding?: DivisionBuildingRef;
  weekday?: TemplateAssignmentWeekday[];
  timeSlot: TemplateAssignmentTimeSlot[];
}

/** Create body (FVO): id, href and server-managed dates are never sent. */
export interface TemplateAssignment_FVO {
  frequency: 'daily' | 'weekly' | 'monthly';
  dayOfMonth?: number;
  startDate: string;
  endDate?: string;
  checklistTemplate: ChecklistTemplateRef;
  divisionBuilding: DivisionBuildingRef;
  weekday?: TemplateAssignmentWeekday[];
  timeSlot: TemplateAssignmentTimeSlot[];
}

/** Update body (MVO). */
export interface TemplateAssignment_MVO {
  frequency?: 'daily' | 'weekly' | 'monthly';
  dayOfMonth?: number;
  startDate?: string;
  endDate?: string;
  checklistTemplate?: ChecklistTemplateRef;
  divisionBuilding?: DivisionBuildingRef;
  weekday?: TemplateAssignmentWeekday[];
  timeSlot?: TemplateAssignmentTimeSlot[];
}

export interface TemplateAssignmentTarget {
  id: string;
  href?: string;
  note?: string;
  templateAssignment?: TemplateAssignmentRef;
  floor?: FloorRef;
  area?: AreaRef;
}

/** Create body (FVO): id, href and server-managed dates are never sent. */
export interface TemplateAssignmentTarget_FVO {
  note?: string;
  templateAssignment: TemplateAssignmentRef;
  floor?: FloorRef;
  area?: AreaRef;
}

/** Update body (MVO). */
export interface TemplateAssignmentTarget_MVO {
  note?: string;
  templateAssignment?: TemplateAssignmentRef;
  floor?: FloorRef;
  area?: AreaRef;
}

export interface TemplateAssignmentAssignee {
  id: string;
  href?: string;
  note?: string;
  templateAssignment?: TemplateAssignmentRef;
  user?: AppUserRef;
  userGroup?: UserGroupRef;
}

/** Create body (FVO): id, href and server-managed dates are never sent. */
export interface TemplateAssignmentAssignee_FVO {
  note?: string;
  templateAssignment: TemplateAssignmentRef;
  user?: AppUserRef;
  userGroup?: UserGroupRef;
}

/** Update body (MVO). */
export interface TemplateAssignmentAssignee_MVO {
  note?: string;
  templateAssignment?: TemplateAssignmentRef;
  user?: AppUserRef;
  userGroup?: UserGroupRef;
}

export interface ChecklistInstance {
  id: string;
  href?: string;
  name?: string;
  periodDate?: string;
  status?: 'Not Started' | 'In Progress' | 'Pending Verification' | 'Revision Required' | 'Completed' | 'Rejected' | 'Expired' | 'Cancelled';
  slotName?: string;
  availableAt?: string;
  dueAt?: string;
  cutoffAt?: string;
  cancelReason?: string;
  templateVersion?: TemplateVersionRef;
  templateAssignment?: TemplateAssignmentRef;
  divisionBuilding?: DivisionBuildingRef;
  floor?: FloorRef;
  area?: AreaRef;
  assignee?: AppUserRef;
}

/** Create body (FVO): id, href and server-managed dates are never sent. */
export interface ChecklistInstance_FVO {
  periodDate: string;
  slotName?: string;
  availableAt?: string;
  dueAt: string;
  cutoffAt?: string;
  templateVersion: TemplateVersionRef;
  divisionBuilding: DivisionBuildingRef;
  floor?: FloorRef;
  area?: AreaRef;
  assignee?: AppUserRef;
}

/** Update body (MVO). */
export interface ChecklistInstance_MVO {
  periodDate?: string;
  slotName?: string;
  availableAt?: string;
  dueAt?: string;
  cutoffAt?: string;
  templateVersion?: TemplateVersionRef;
  divisionBuilding?: DivisionBuildingRef;
  floor?: FloorRef;
  area?: AreaRef;
}

export interface StatusHistory {
  id: string;
  href?: string;
  fromStatus?: 'Not Started' | 'In Progress' | 'Pending Verification' | 'Revision Required' | 'Completed' | 'Rejected' | 'Expired' | 'Cancelled';
  toStatus?: 'Not Started' | 'In Progress' | 'Pending Verification' | 'Revision Required' | 'Completed' | 'Rejected' | 'Expired' | 'Cancelled';
  occurredAt?: string;
  reason?: string;
  checklist?: ChecklistInstanceRef;
  assignee?: AppUserRef;
  actor?: AppUserRef;
}

export interface ChecklistSubmission {
  id: string;
  href?: string;
  name?: string;
  roundNumber?: number;
  startedAt?: string;
  lastSavedAt?: string;
  submittedAt?: string;
  note?: string;
  contentHash?: string;
  divisionSnapshot?: string;
  buildingSnapshot?: string;
  floorSnapshot?: string;
  areaSnapshot?: string;
  executorSnapshot?: string;
  checklist?: ChecklistInstanceRef;
  executor?: AppUserRef;
}

export interface ChecklistAnswer {
  id: string;
  href?: string;
  fieldCode?: string;
  value?: string;
  notApplicable?: boolean;
  filledAt?: string;
  checklistSubmission?: ChecklistSubmissionRef;
  filledBy?: AppUserRef;
  selectedOption?: ChecklistAnswerSelectedOption[];
}

export interface ChecklistAttachment {
  id: string;
  href?: string;
  fileName?: string;
  fileType?: string;
  fileSize?: number;
  fileUrl?: string;
  uploadedAt?: string;
  removedAt?: string;
  checklistAnswer?: ChecklistAnswerRef;
  uploadedBy?: AppUserRef;
}

export interface DigitalSignature {
  id: string;
  href?: string;
  imageUrl?: string;
  signedAt?: string;
  removedAt?: string;
  checklistAnswer?: ChecklistAnswerRef;
  signer?: AppUserRef;
}

export interface Verification {
  id: string;
  href?: string;
  decision?: 'approve' | 'request_revision' | 'reject';
  note?: string;
  decidedAt?: string;
  level?: number;
  checklistSubmission?: ChecklistSubmissionRef;
  verifier?: AppUserRef;
  flaggedField?: VerificationFlaggedField[];
}

export interface NotificationRule {
  id: string;
  href?: string;
  name?: string;
  eventCode?: 'N-01' | 'N-02' | 'N-03' | 'N-04' | 'N-05' | 'N-06' | 'N-07' | 'N-08' | 'N-09' | 'N-10' | 'N-11';
  enabled?: boolean;
  reminderMinutes?: number;
  recipientType?: NotificationRuleRecipientType[];
}

/** Update body (MVO). */
export interface NotificationRule_MVO {
  name?: string;
  eventCode?: 'N-01' | 'N-02' | 'N-03' | 'N-04' | 'N-05' | 'N-06' | 'N-07' | 'N-08' | 'N-09' | 'N-10' | 'N-11';
  enabled?: boolean;
  reminderMinutes?: number;
  recipientType?: NotificationRuleRecipientType[];
}

export interface Notification {
  id: string;
  href?: string;
  message?: string;
  sentAt?: string;
  status?: 'pending' | 'sent' | 'failed';
  notificationRule?: NotificationRuleRef;
  recipient?: AppUserRef;
  checklist?: ChecklistInstanceRef;
}

export interface AppConfiguration {
  id: string;
  href?: string;
  name?: string;
  parameterKey?: string;
  value?: string;
  unit?: string;
  minValue?: string;
  maxValue?: string;
  description?: string;
}

/** Update body (MVO). */
export interface AppConfiguration_MVO {
  name?: string;
  parameterKey?: string;
  value?: string;
  unit?: string;
  minValue?: string;
  maxValue?: string;
  description?: string;
}

export interface AuditLog {
  id: string;
  href?: string;
  occurredAt?: string;
  action?: 'create' | 'update' | 'delete' | 'resetPassword' | 'start' | 'submit' | 'approve' | 'revise' | 'attach' | 'detach' | 'publish' | 'release' | 'expire' | 'deactivate' | 'activate' | 'revoke' | 'close' | 'handOver' | 'decide' | 'followUp' | 'newVersion' | 'assign' | 'cancel';
  objectType?: 'operationalDomain' | 'formType' | 'workType' | 'division' | 'building' | 'floor' | 'area' | 'divisionBuilding' | 'user' | 'role' | 'permission' | 'rolePermission' | 'userAccessMapping' | 'userAccessDomain' | 'userAssignment' | 'userGroup' | 'userGroupMember' | 'accessReview' | 'accessReviewItem' | 'checklistTemplate' | 'templateVersion' | 'templateAssignment' | 'templateAssignmentTarget' | 'templateAssignmentAssignee' | 'checklist' | 'statusHistory' | 'checklistSubmission' | 'checklistAnswer' | 'checklistAttachment' | 'digitalSignature' | 'verification' | 'notificationRule' | 'notification' | 'appConfiguration';
  objectNameSnapshot?: string;
  reason?: string;
  actor?: AppUserRef;
  change?: AuditLogChange[];
}
