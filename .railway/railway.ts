import { defineRailway, project, service, volume } from 'railway/iac';

export default defineRailway(() => {
  const data = volume('lingua-ledger-volume', { region: 'us-west2', sizeMB: 5000 });
  const ledger = service('lingua-ledger', {
    build: { builder: 'DOCKERFILE', dockerfilePath: 'Dockerfile' },
    healthcheck: '/healthz',
    healthcheckTimeout: 60,
    // One copy only. Two cannot share a SQLite file.
    replicas: { 'us-west2': 1 },
    volumeMounts: { '/data': { ...data, backupSchedules: ['DAILY', 'WEEKLY'] } },
  });
  // Settings and secrets stay on Railway, out of this public file.
  return project('lingua-ledger', { variables: { managed: false }, resources: [ledger, data] });
});
