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

class CraftedNotionOfflineDB extends Dexie {
  queuedVisits!: Table<QueuedVisitUpdate, number>;
  queuedRooms!: Table<QueuedRoomCreate, number>;
  queuedPhotos!: Table<QueuedPhotoUpload, number>;

  constructor() {
    super('CraftedNotionOfflineDB');
    this.version(1).stores({
      queuedVisits: '++id, visitId, clientUpdatedAt',
      queuedRooms: '++id, localId, siteVisitId, leadId, projectId',
      queuedPhotos: '++id, localId, entityType, entityId',
    });
  }
}

export const offlineDb = new CraftedNotionOfflineDB();
