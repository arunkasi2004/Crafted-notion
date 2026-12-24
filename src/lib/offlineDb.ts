import Dexie, { type Table } from 'dexie';

export interface QueuedVisitUpdate {
  id?: number;
  visitId: string;
  patch: Record<string, unknown>;
  clientUpdatedAt: string;
  createdAt: string;
}

export interface QueuedRoomCreate {
  id?: number;
  localId: string;
  leadId: string | null;
  projectId: string | null;
  siteVisitId: string | null;
  name: string;
  lengthFt: number;
  widthFt: number;
  heightFt: number;
  deductionsSqFt: number;
  notes: string | null;
  measuredAt: string;
  measuredBy: string | null;
  clientUpdatedAt: string;
}

export interface QueuedPhotoUpload {
  id?: number;
  localId: string;
  entityType: 'site_visit' | 'room' | 'project' | 'lead';
  entityId: string;
  fileName: string;
  caption: string | null;
  kind: 'photo' | 'plan' | 'sketch' | 'file';
  blob: Blob;
  sizeBytes: number;
  createdAt: string;
}

export interface QueuedAttendanceEvent {
  id?: number;
  localId: string;
  action: 'check_in' | 'check_out';
  userId: string;
  workMode: 'Office' | 'Project site' | 'Client meeting';
  projectId: string | null;
  siteVisitId: string | null;
  deviceTime: string;
  latitude: number | null;
  longitude: number | null;
  notes: string | null;
}

export interface QueuedDailyReport {
  id?: number;
  localId: string;
  projectId: string;
  reportDate: string;
  weather: string | null;
  workSummary: string;
  attendanceHours: number;
  deliveriesSummary?: string | null;
  photoPaths?: string[];
  status: 'Draft' | 'Submitted';
  createdAt: string;
}

class CraftedNotionOfflineDB extends Dexie {
  queuedVisits!: Table<QueuedVisitUpdate, number>;
  queuedRooms!: Table<QueuedRoomCreate, number>;
  queuedPhotos!: Table<QueuedPhotoUpload, number>;
  queuedAttendance!: Table<QueuedAttendanceEvent, number>;
  queuedDailyReports!: Table<QueuedDailyReport, number>;

  constructor() {
    super('CraftedNotionOfflineDB');
    this.version(1).stores({
      queuedVisits: '++id, visitId, clientUpdatedAt',
      queuedRooms: '++id, localId, siteVisitId, leadId, projectId',
      queuedPhotos: '++id, localId, entityType, entityId',
    });
    this.version(2).stores({
      queuedVisits: '++id, visitId, clientUpdatedAt',
      queuedRooms: '++id, localId, siteVisitId, leadId, projectId',
      queuedPhotos: '++id, localId, entityType, entityId',
      queuedAttendance: '++id, localId, userId, action, deviceTime',
    });
    this.version(3).stores({
      queuedVisits: '++id, visitId, clientUpdatedAt',
      queuedRooms: '++id, localId, siteVisitId, leadId, projectId',
      queuedPhotos: '++id, localId, entityType, entityId',
      queuedAttendance: '++id, localId, userId, action, deviceTime',
      queuedDailyReports: '++id, localId, projectId, reportDate',
    });
  }
}

export const offlineDb = new CraftedNotionOfflineDB();
