"use client";

import Dexie, { Table } from "dexie";

export interface PendingTestLog {
  id?: number;
  equipmentId: string;
  submissionId?: string;
  ownerId?: string;
  type: string;
  testCode?: string;
  requirementKey?: string;
  result: "PASS" | "FAIL";
  hoursUsed?: string;
  notes?: string;
  timestamp: string;
  syncError?: string;
  failedAt?: string;
}

export interface PendingWeeklyBatch {
  submissionId: string;
  ownerId: string;
  timestamp: string;
  confirmed: true;
  windowId: string;
  items: { equipmentId: string; requirementId: string }[];
  syncError?: string;
  failedAt?: string;
}

export interface PendingAfterUseBatch {
  submissionId: string;
  ownerId: string;
  timestamp: string;
  incidentRef?: string;
  items: {
    equipmentId: string;
    result: "PASS" | "FAIL";
    hoursUsed?: string;
    notes?: string;
  }[];
  syncError?: string;
  failedAt?: string;
}

export class ETTDatabase extends Dexie {
  pendingLogs!: Table<PendingTestLog>;
  pendingWeeklyBatches!: Table<PendingWeeklyBatch, string>;
  pendingAfterUseBatches!: Table<PendingAfterUseBatch, string>;

  constructor() {
    super("ETTDatabase");
    this.version(3)
      .stores({
        pendingLogs: "++id, equipmentId, timestamp",
      })
      .upgrade(() => {
        // No migration required because new fields (testCode, hoursUsed) are optional
        // and existing records remain valid for version 3.
        // No migration required because new fields (testCode, hoursUsed) are optional
        // and existing records remain valid for version 3.
        // Migration logic if needed
      });
    this.version(4).stores({ pendingWeeklyBatches: "submissionId" });
    this.version(5).stores({ pendingAfterUseBatches: "submissionId" });
  }
}

export const db = new ETTDatabase();
