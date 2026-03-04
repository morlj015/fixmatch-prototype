import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import crypto from 'crypto';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3080;
const DB_PATH = path.join(__dirname, 'data.json');

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const seed = {
  users: [
    { id: 'u-home-1', name: 'Sarah Tenant', role: 'property_user' },
    { id: 'u-home-2', name: 'Liam Landlord', role: 'property_user' },
    { id: 'c-plumb-1', name: 'QuickFlow Plumbing', role: 'contractor', trade: 'plumber', approved: true },
    { id: 'c-elec-1', name: 'BrightSpark Electrical', role: 'contractor', trade: 'electrician', approved: true },
    { id: 'c-hand-1', name: 'HandyFix Services', role: 'contractor', trade: 'general', approved: false },
    { id: 'admin-1', name: 'Platform Admin', role: 'admin' }
  ],
  jobs: [],
  alerts: [],
  chats: [],
  chatReads: [],
  typing: []
};

function loadDb() {
  if (!fs.existsSync(DB_PATH)) {
    fs.writeFileSync(DB_PATH, JSON.stringify(seed, null, 2));
  }
  const db = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
  if (!Array.isArray(db.chats)) db.chats = [];
  if (!Array.isArray(db.chatReads)) db.chatReads = [];
  if (!Array.isArray(db.typing)) db.typing = [];
  if (!db.users.find(u => u.id === 'admin-1')) db.users.push({ id: 'admin-1', name: 'Platform Admin', role: 'admin' });
  return db;
}

function saveDb(db) {
  fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2));
}

// Simulate atomic accept in single process by reading/writing synchronously.
app.post('/api/jobs', (req, res) => {
  const { userId, title, description, trade, postcode } = req.body;
  if (!userId || !title || !description || !trade) {
    return res.status(400).json({ error: 'Missing required fields' });
  }

  const db = loadDb();
  const user = db.users.find(u => u.id === userId && u.role === 'property_user');
  if (!user) return res.status(403).json({ error: 'Only property users can create jobs' });

  const job = {
    id: crypto.randomUUID(),
    userId,
    title,
    description,
    trade,
    postcode: postcode || '',
    status: 'open',
    createdAt: new Date().toISOString(),
    acceptedBy: null,
    acceptedAt: null
  };

  db.jobs.unshift(job);
  db.alerts.push({
    id: crypto.randomUUID(),
    userId,
    message: `Your job \"${title}\" is live and visible to approved ${trade}s.`,
    createdAt: new Date().toISOString(),
    read: false
  });
  saveDb(db);

  res.json(job);
});

app.get('/api/jobs', (req, res) => {
  const { trade, mine, userId } = req.query;
  const db = loadDb();

  let jobs = [...db.jobs];
  if (trade) jobs = jobs.filter(j => j.trade === trade);
  if (mine === '1' && userId) jobs = jobs.filter(j => j.userId === userId);

  const result = jobs.map(j => ({
    ...j,
    ownerName: db.users.find(u => u.id === j.userId)?.name || 'Unknown',
    acceptedByName: j.acceptedBy ? (db.users.find(u => u.id === j.acceptedBy)?.name || 'Unknown') : null
  }));

  res.json(result);
});

app.post('/api/jobs/:id/accept', (req, res) => {
  const { contractorId } = req.body;
  const { id } = req.params;

  const db = loadDb();
  const contractor = db.users.find(u => u.id === contractorId && u.role === 'contractor');
  if (!contractor || !contractor.approved) {
    return res.status(403).json({ error: 'Only approved contractors can accept jobs' });
  }

  const job = db.jobs.find(j => j.id === id);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  if (job.trade !== contractor.trade && contractor.trade !== 'general') {
    return res.status(403).json({ error: `This job is for ${job.trade}s` });
  }
  if (job.status !== 'open') {
    return res.status(409).json({ error: 'Job already accepted', acceptedBy: job.acceptedBy });
  }

  job.status = 'accepted';
  job.acceptedBy = contractor.id;
  job.acceptedAt = new Date().toISOString();

  db.alerts.push({
    id: crypto.randomUUID(),
    userId: job.userId,
    message: `Match found! ${contractor.name} accepted your job \"${job.title}\".`,
    createdAt: new Date().toISOString(),
    read: false
  });

  db.alerts.push({
    id: crypto.randomUUID(),
    userId: contractor.id,
    message: `You matched with ${db.users.find(u => u.id === job.userId)?.name || 'a property user'} for \"${job.title}\".`,
    createdAt: new Date().toISOString(),
    read: false
  });

  saveDb(db);
  res.json({ ok: true, job });
});

app.get('/api/users', (_req, res) => {
  const db = loadDb();
  res.json(db.users);
});

app.get('/api/alerts/:userId', (req, res) => {
  const db = loadDb();
  const alerts = db.alerts
    .filter(a => a.userId === req.params.userId)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  res.json(alerts);
});

app.get('/api/dashboard', (req, res) => {
  const { propertyUserId, contractorId } = req.query;
  const db = loadDb();

  const propertyJobs = propertyUserId ? db.jobs.filter(j => j.userId === propertyUserId) : [];

  const contractor = contractorId
    ? db.users.find(u => u.id === contractorId && u.role === 'contractor')
    : null;

  const contractorTradeJobs = contractor
    ? db.jobs.filter(j => j.trade === contractor.trade || contractor.trade === 'general')
    : [];

  const contractorAccepted = contractor
    ? db.jobs.filter(j => j.acceptedBy === contractor.id)
    : [];

  const metrics = {
    platform: {
      totalJobs: db.jobs.length,
      openJobs: db.jobs.filter(j => j.status === 'open').length,
      acceptedJobs: db.jobs.filter(j => j.status === 'accepted').length,
      approvedContractors: db.users.filter(u => u.role === 'contractor' && u.approved).length,
      pendingContractors: db.users.filter(u => u.role === 'contractor' && !u.approved).length
    },
    propertyUser: {
      total: propertyJobs.length,
      open: propertyJobs.filter(j => j.status === 'open').length,
      accepted: propertyJobs.filter(j => j.status === 'accepted').length
    },
    contractor: {
      matchingOpen: contractorTradeJobs.filter(j => j.status === 'open').length,
      acceptedByMe: contractorAccepted.length,
      acceptanceRate: contractorTradeJobs.length
        ? Math.round((contractorAccepted.length / contractorTradeJobs.length) * 100)
        : 0
    }
  };

  res.json(metrics);
});

app.get('/api/admin/contractors', (_req, res) => {
  const db = loadDb();
  const contractors = db.users.filter(u => u.role === 'contractor');
  res.json(contractors);
});

app.post('/api/admin/contractors/:id/approval', (req, res) => {
  const { approved } = req.body;
  const db = loadDb();
  const contractor = db.users.find(u => u.id === req.params.id && u.role === 'contractor');
  if (!contractor) return res.status(404).json({ error: 'Contractor not found' });

  contractor.approved = !!approved;
  db.alerts.push({
    id: crypto.randomUUID(),
    userId: contractor.id,
    message: `Your contractor account has been ${contractor.approved ? 'approved' : 'set to pending review'} by admin.`,
    createdAt: new Date().toISOString(),
    read: false
  });

  saveDb(db);
  res.json({ ok: true, contractor });
});

app.get('/api/chats/:jobId', (req, res) => {
  const { viewerId } = req.query;
  const db = loadDb();
  const job = db.jobs.find(j => j.id === req.params.jobId);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  if (job.status !== 'accepted') return res.status(400).json({ error: 'Chat is available only after job acceptance' });

  const allowedIds = [job.userId, job.acceptedBy];
  if (viewerId && !allowedIds.includes(viewerId)) return res.status(403).json({ error: 'Not allowed in this chat' });

  const thread = db.chats
    .filter(m => m.jobId === job.id)
    .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))
    .map(m => ({
      ...m,
      senderName: db.users.find(u => u.id === m.senderId)?.name || 'Unknown'
    }));

  res.json(thread);
});

app.post('/api/chats/:jobId', (req, res) => {
  const { senderId, text } = req.body;
  if (!senderId || !text?.trim()) return res.status(400).json({ error: 'senderId and text are required' });

  const db = loadDb();
  const job = db.jobs.find(j => j.id === req.params.jobId);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  if (job.status !== 'accepted') return res.status(400).json({ error: 'Chat is available only after job acceptance' });

  const allowedSenderIds = [job.userId, job.acceptedBy];
  if (!allowedSenderIds.includes(senderId)) return res.status(403).json({ error: 'Not allowed in this chat' });

  const message = {
    id: crypto.randomUUID(),
    jobId: job.id,
    senderId,
    text: text.trim(),
    createdAt: new Date().toISOString()
  };

  db.chats.push(message);

  const readRecord = db.chatReads.find(r => r.userId === senderId && r.jobId === job.id);
  if (readRecord) readRecord.lastReadAt = new Date().toISOString();
  else db.chatReads.push({ userId: senderId, jobId: job.id, lastReadAt: new Date().toISOString() });

  const recipientId = senderId === job.userId ? job.acceptedBy : job.userId;
  db.alerts.push({
    id: crypto.randomUUID(),
    userId: recipientId,
    message: `New message on job \"${job.title}\".`,
    createdAt: new Date().toISOString(),
    read: false
  });

  saveDb(db);
  res.json({ ok: true, message });
});

app.get('/api/chats/unread/:userId', (req, res) => {
  const db = loadDb();
  const userId = req.params.userId;

  const acceptedJobs = db.jobs.filter(j => j.status === 'accepted' && (j.userId === userId || j.acceptedBy === userId));
  const unread = {};

  for (const job of acceptedJobs) {
    const readRecord = db.chatReads.find(r => r.userId === userId && r.jobId === job.id);
    const lastReadAt = readRecord ? new Date(readRecord.lastReadAt).getTime() : 0;

    unread[job.id] = db.chats.filter(m =>
      m.jobId === job.id &&
      m.senderId !== userId &&
      new Date(m.createdAt).getTime() > lastReadAt
    ).length;
  }

  res.json(unread);
});

app.post('/api/chats/:jobId/read', (req, res) => {
  const { userId } = req.body;
  if (!userId) return res.status(400).json({ error: 'userId is required' });

  const db = loadDb();
  const job = db.jobs.find(j => j.id === req.params.jobId);
  if (!job) return res.status(404).json({ error: 'Job not found' });

  if (![job.userId, job.acceptedBy].includes(userId)) {
    return res.status(403).json({ error: 'Not allowed in this chat' });
  }

  const readRecord = db.chatReads.find(r => r.userId === userId && r.jobId === job.id);
  if (readRecord) readRecord.lastReadAt = new Date().toISOString();
  else db.chatReads.push({ userId, jobId: job.id, lastReadAt: new Date().toISOString() });

  saveDb(db);
  res.json({ ok: true });
});

app.post('/api/chats/:jobId/typing', (req, res) => {
  const { userId, isTyping } = req.body;
  if (!userId) return res.status(400).json({ error: 'userId is required' });

  const db = loadDb();
  const job = db.jobs.find(j => j.id === req.params.jobId);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  if (![job.userId, job.acceptedBy].includes(userId)) {
    return res.status(403).json({ error: 'Not allowed in this chat' });
  }

  const existing = db.typing.find(t => t.jobId === job.id && t.userId === userId);
  if (existing) {
    existing.isTyping = !!isTyping;
    existing.updatedAt = new Date().toISOString();
  } else {
    db.typing.push({ jobId: job.id, userId, isTyping: !!isTyping, updatedAt: new Date().toISOString() });
  }

  saveDb(db);
  res.json({ ok: true });
});

app.get('/api/chats/:jobId/typing', (req, res) => {
  const { viewerId } = req.query;
  const db = loadDb();
  const job = db.jobs.find(j => j.id === req.params.jobId);
  if (!job) return res.status(404).json({ error: 'Job not found' });

  const now = Date.now();
  const freshTyping = db.typing.filter(t => now - new Date(t.updatedAt).getTime() < 10000 && t.isTyping);
  db.typing = freshTyping;
  saveDb(db);

  const active = freshTyping
    .filter(t => t.jobId === job.id && t.userId !== viewerId)
    .map(t => ({ userId: t.userId, name: db.users.find(u => u.id === t.userId)?.name || 'Unknown' }));

  res.json(active);
});

app.post('/api/alerts/:id/read', (req, res) => {
  const db = loadDb();
  const alert = db.alerts.find(a => a.id === req.params.id);
  if (!alert) return res.status(404).json({ error: 'Alert not found' });
  alert.read = true;
  saveDb(db);
  res.json({ ok: true });
});

app.post('/api/reset', (_req, res) => {
  saveDb(seed);
  res.json({ ok: true });
});

app.get('*', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`PropMatch prototype running on http://localhost:${PORT}`);
});
