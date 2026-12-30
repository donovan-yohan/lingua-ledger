import { api } from './api';

export interface TeachingKey {
  id: string;
  name: string;
  goals: boolean;
  reports: boolean;
  approvalRequired: boolean;
  expires: number;
}
export const keysPath = '/api/classroom/keys';
export const teachingAgents = (owner: string) => api<TeachingKey[]>(keysPath, 'GET', undefined, 6000, owner);
