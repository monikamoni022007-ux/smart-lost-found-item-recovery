import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { evaluateMatchesWithGemini } from './server/aiMatcher.ts';
import { evaluatePairAlgorithmically } from './server/matchingEngine.ts';
import { store, verifyPassword, type StoredUser } from './server/store.ts';
import type {
  ClaimStatus,
  ItemReport,
  PublicSummary,
  ReportStatus,
  SmartMatch,
  UserRole,
  VerificationStatus,
} from './src/types.ts';

const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));

interface AuthedRequest extends Request {
  user?: StoredUser;
  authToken?: string;
}

function extractToken(req: Request): string | undefined {
  const header = req.headers.authorization;
  if (!header) return undefined;
  if (header.startsWith('Bearer ')) return header.slice(7).trim();
  return header.trim();
}

function optionalAuth(req: AuthedRequest, _res: Response, next: NextFunction) {
  const token = extractToken(req);
  const user = store.getUserByToken(token);
  if (user && user.active) {
    req.user = user;
    req.authToken = token;
  }
  next();
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const token = extractToken(req);
  const user = store.getUserByToken(token);
  if (!user) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  if (!user.active) {
    res.status(403).json({
      error: 'Your account has been deactivated by an administrator.',
    });
    return;
  }
  req.user = user;
  req.authToken = token;
  next();
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.user || req.user.role !== 'admin') {
    res.status(403).json({ error: 'Administrator privileges required.' });
    return;
  }
  next();
}

function sanitizeReportForViewer(report: ItemReport, viewer: StoredUser): ItemReport {
  if (viewer.role === 'admin' || report.userId === viewer.id) {
    return report;
  }
  return {
    ...report,
    title: `Found ${report.category} Item`,
    description:
      'Detailed description is hidden to prevent false claims. Submit an ownership claim with identifying proof to verify.',
    location: `${report.building} · Exact location verified by admin`,
    colorBrand: 'Hidden for ownership verification',
    identifyingMarks: 'Hidden for ownership verification',
    contactPreference: 'Campus Security Verification Desk',
    imageUrl: undefined,
    reporterName: 'Verified Finder',
    reporterEmail: 'protected',
    isMasked: true,
  };
}

function sanitizeMatchForViewer(
  match: SmartMatch,
  found: ItemReport | undefined,
  viewer: StoredUser
): SmartMatch {
  if (viewer.role === 'admin') {
    return match;
  }
  return {
    ...match,
    reasons: [
      `Item name & brand similarity: ${match.breakdown.nameScore}%`,
      `Description & marks similarity: ${match.breakdown.descriptionScore}%`,
      match.breakdown.categoryScore === 100
        ? `Exact category match (${found?.category ?? 'Matched'})`
        : `Category similarity: ${match.breakdown.categoryScore}%`,
      match.breakdown.locationScore >= 80
        ? `Same campus building (${found?.building ?? 'Verified'})`
        : `Location proximity: ${match.breakdown.locationScore}%`,
      `Date proximity: ${match.breakdown.dateScore}%`,
    ],
    aiSummary: `${match.similarityScore}% candidate match detected in ${found?.building ?? 'Campus'}. Submit ownership proof for administrator verification.`,
  };
}

function getCliArg(flag: string): string | undefined {
  const eqPrefix = `${flag}=`;
  for (let i = 2; i < process.argv.length; i += 1) {
    const arg = process.argv[i];
    if (arg === flag && process.argv[i + 1]) {
      return process.argv[i + 1];
    }
    if (arg.startsWith(eqPrefix)) {
      return arg.slice(eqPrefix.length);
    }
  }
  return undefined;
}

function isAllowedOrigin(origin: string | undefined): boolean {
  if (!origin) return false;
  try {
    const parsed = new URL(origin);
    const hostname = parsed.hostname.toLowerCase();
    if (hostname === 'localhost' || hostname === '127.0.0.1') return true;
    if (hostname.endsWith('.run.app')) return true;

    const appUrl = process.env.APP_URL;
    if (appUrl && appUrl !== 'MY_APP_URL') {
      try {
        if (new URL(appUrl).origin === parsed.origin) return true;
      } catch {
        // ignore invalid APP_URL
      }
    }

    const allowedHosts = (process.env.NG_ALLOWED_HOSTS || '')
      .split(',')
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean);
    if (allowedHosts.includes(hostname)) return true;
  } catch {
    return false;
  }
  return false;
}

async function startServer() {
  const app = express();
  const cliPort = getCliArg('--port');
  const cliHost = getCliArg('--host');
  const PORT = Number(cliPort || process.env.PORT || 3000);
  const HOST = cliHost || process.env.HOST || '0.0.0.0';

  app.set('trust proxy', 1);

  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && isAllowedOrigin(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use(express.json({ limit: '6mb' }));
  app.use(optionalAuth);

  app.get('/api/health', (req, res) => {
    res.json({
      ok: true,
      status: 'healthy',
      environment: process.env.NODE_ENV || 'development',
      host: req.get('host') || null,
      appUrl:
        process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL'
          ? process.env.APP_URL
          : null,
    });
  });

  // Public summary for Landing Page
  app.get('/api/public/summary', (_req, res) => {
    const state = store.getState();
    const totalLost = state.reports.filter((r) => r.type === 'lost').length;
    const totalFound = state.reports.filter((r) => r.type === 'found').length;
    const successfulMatches = state.matches.filter(
      (m) => m.status === 'confirmed' || m.status === 'resolved'
    ).length;
    const pendingReports = state.reports.filter((r) => r.status === 'pending').length;
    const resolvedOrMatched = state.reports.filter(
      (r) => r.status === 'matched' || r.status === 'resolved'
    ).length;
    const recoveryRate =
      state.reports.length > 0
        ? Math.round((resolvedOrMatched / state.reports.length) * 100)
        : 0;

    const summary: PublicSummary = {
      totalLost,
      totalFound,
      successfulMatches,
      pendingReports,
      recoveryRate,
      demoCount: state.reports.filter((r) => r.isDemo).length,
      userRecordCount: state.reports.filter((r) => !r.isDemo).length,
    };
    res.json(summary);
  });

  // Auth routes
  app.post('/api/auth/register', (req, res) => {
    const { name, email, password, department } = req.body as {
      name?: string;
      email?: string;
      password?: string;
      department?: string;
    };

    if (!name?.trim() || !email?.trim() || !password) {
      res.status(400).json({ error: 'Name, email, and password are required.' });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters.' });
      return;
    }
    if (store.findUserByEmail(email)) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    // Public self-registration always creates standard 'user' accounts
    const user = store.createUser({
      name,
      email,
      password,
      department: department || 'General Campus',
      role: 'user',
    });
    const token = store.createSession(user.id);
    res.status(201).json({ token, user: store.sanitizeUser(user) });
  });

  app.post('/api/auth/login', (req, res) => {
    const { email, password, portalType } = req.body as {
      email?: string;
      password?: string;
      portalType?: UserRole;
    };
    if (!email?.trim() || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }
    const user = store.findUserByEmail(email);
    if (!user || !verifyPassword(password, user.passwordHash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }
    if (!user.active) {
      res.status(403).json({
        error: 'This account is currently deactivated. Please contact an administrator.',
      });
      return;
    }
    if (portalType === 'admin' && user.role !== 'admin') {
      res.status(403).json({
        error: 'Administrator privileges are required for Admin Login. Please use User Login.',
      });
      return;
    }
    if (portalType === 'user' && user.role === 'admin') {
      res.status(403).json({
        error: 'Administrator accounts must sign in through the Admin Login tab.',
      });
      return;
    }
    const token = store.createSession(user.id);
    res.json({ token, user: store.sanitizeUser(user) });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    res.json({ user: store.sanitizeUser(req.user!) });
  });

  app.patch('/api/auth/profile', requireAuth, (req: AuthedRequest, res) => {
    const { name, department, password } = req.body as {
      name?: string;
      department?: string;
      password?: string;
    };
    if (password && password.length < 6) {
      res.status(400).json({ error: 'New password must be at least 6 characters.' });
      return;
    }
    const updated = store.updateUserProfile(req.user!.id, {
      name,
      department,
      password,
    });
    if (!updated) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    res.json({ user: updated });
  });

  app.post('/api/auth/logout', requireAuth, (req: AuthedRequest, res) => {
    if (req.authToken) store.deleteSession(req.authToken);
    res.json({ ok: true });
  });

  // Categories (read for all authenticated users)
  app.get('/api/categories', requireAuth, (_req, res) => {
    res.json({ categories: store.getState().categories });
  });

  // Reports CRUD (lost items are strictly private to owner + admin; found items are masked for non-owners)
  app.get('/api/reports', requireAuth, (req: AuthedRequest, res) => {
    const user = req.user!;
    const state = store.getState();
    if (user.role === 'admin') {
      res.json({ reports: state.reports });
      return;
    }
    const visible = state.reports
      .filter(
        (r) =>
          r.userId === user.id ||
          (r.type === 'found' && r.verificationStatus !== 'rejected')
      )
      .map((r) => sanitizeReportForViewer(r, user));
    res.json({ reports: visible });
  });

  app.get('/api/reports/:id', requireAuth, (req: AuthedRequest, res) => {
    const user = req.user!;
    const reportId = String(req.params.id);
    const report = store.getState().reports.find((r) => r.id === reportId);
    if (!report) {
      res.status(404).json({ error: 'Report not found.' });
      return;
    }
    if (
      user.role !== 'admin' &&
      report.userId !== user.id &&
      (report.type === 'lost' || report.verificationStatus === 'rejected')
    ) {
      res.status(403).json({ error: 'You do not have permission to view this private report.' });
      return;
    }
    res.json({ report: sanitizeReportForViewer(report, user) });
  });

  app.get('/api/reports/:id/image', requireAuth, (req: AuthedRequest, res) => {
    const user = req.user!;
    const reportId = String(req.params.id);
    const report = store.getState().reports.find((r) => r.id === reportId);
    if (!report) {
      res.status(404).json({ error: 'Report not found.' });
      return;
    }
    if (user.role !== 'admin' && report.userId !== user.id) {
      res.status(403).json({ error: 'You are not authorized to access this item image.' });
      return;
    }
    const privatePath = store.getPrivateImageFilePath(report.id);
    if (privatePath) {
      res.sendFile(privatePath);
      return;
    }
    if (report.imageUrl && report.imageUrl.startsWith('/src/assets/images/')) {
      const assetsBase = path.resolve(ROOT_DIR, 'src', 'assets', 'images');
      const safeName = path.basename(report.imageUrl);
      const assetPath = path.resolve(assetsBase, safeName);
      if (assetPath.startsWith(assetsBase + path.sep) && fs.existsSync(assetPath)) {
        res.sendFile(assetPath);
        return;
      }
    }
    res.status(404).json({ error: 'Image not found for this report.' });
  });

  app.post('/api/reports', requireAuth, (req: AuthedRequest, res) => {
    const user = req.user!;
    const body = req.body as Partial<ItemReport>;

    if (
      !body.type ||
      !body.title?.trim() ||
      !body.description?.trim() ||
      !body.category ||
      !body.location?.trim() ||
      !body.dateOccurred
    ) {
      res.status(400).json({
        error: 'Type, item title, description, category, location, and date are required.',
      });
      return;
    }

    const created = store.addReport({
      type: body.type === 'found' ? 'found' : 'lost',
      title: body.title.trim(),
      description: body.description.trim(),
      category: body.category,
      location: body.location.trim(),
      building: body.building?.trim() || body.location.trim().split('·')[0].trim(),
      dateOccurred: body.dateOccurred,
      colorBrand: body.colorBrand?.trim() || 'Unspecified',
      identifyingMarks: body.identifyingMarks?.trim() || 'None listed',
      contactPreference: body.contactPreference?.trim() || user.email,
      imageUrl: body.imageUrl,
      status: 'pending',
      verificationStatus: user.role === 'admin' ? 'verified' : 'pending_review',
      verifiedBy: user.role === 'admin' ? user.name : undefined,
      verifiedAt: user.role === 'admin' ? new Date().toISOString() : undefined,
      userId: user.id,
      reporterName: user.name,
      reporterEmail: user.email,
      isDemo: false,
    });

    res.status(201).json({ report: created });
  });

  app.put('/api/reports/:id', requireAuth, (req: AuthedRequest, res) => {
    const user = req.user!;
    const reportId = String(req.params.id);
    const existing = store.getState().reports.find((r) => r.id === reportId);
    if (!existing) {
      res.status(404).json({ error: 'Report not found.' });
      return;
    }
    if (existing.userId !== user.id && user.role !== 'admin') {
      res.status(403).json({ error: 'You can only edit your own reports.' });
      return;
    }

    const body = req.body as Partial<ItemReport>;
    const safePatch: Partial<ItemReport> = {
      ...(body.title !== undefined ? { title: body.title.trim() } : {}),
      ...(body.description !== undefined ? { description: body.description.trim() } : {}),
      ...(body.category !== undefined ? { category: body.category } : {}),
      ...(body.location !== undefined ? { location: body.location.trim() } : {}),
      ...(body.building !== undefined ? { building: body.building.trim() } : {}),
      ...(body.dateOccurred !== undefined ? { dateOccurred: body.dateOccurred } : {}),
      ...(body.colorBrand !== undefined ? { colorBrand: body.colorBrand.trim() } : {}),
      ...(body.identifyingMarks !== undefined
        ? { identifyingMarks: body.identifyingMarks.trim() }
        : {}),
      ...(body.contactPreference !== undefined
        ? { contactPreference: body.contactPreference.trim() }
        : {}),
      ...(body.imageUrl !== undefined ? { imageUrl: body.imageUrl } : {}),
    };

    if (user.role === 'admin' && body.status) {
      safePatch.status = body.status;
    }

    const updated = store.updateReport(existing.id, safePatch);
    res.json({ report: updated });
  });

  app.delete('/api/reports/:id', requireAuth, (req: AuthedRequest, res) => {
    const user = req.user!;
    const reportId = String(req.params.id);
    const existing = store.getState().reports.find((r) => r.id === reportId);
    if (!existing) {
      res.status(404).json({ error: 'Report not found.' });
      return;
    }
    if (existing.userId !== user.id && user.role !== 'admin') {
      res.status(403).json({ error: 'You can only delete your own reports.' });
      return;
    }
    store.deleteReport(existing.id);
    res.json({ ok: true });
  });

  // AI Smart Matching endpoints
  app.get('/api/matches', requireAuth, (req: AuthedRequest, res) => {
    const user = req.user!;
    const state = store.getState();
    if (user.role === 'admin') {
      res.json({ matches: state.matches });
      return;
    }
    const reportById = new Map(state.reports.map((r) => [r.id, r]));
    const scoped = state.matches
      .filter((m) => {
        const lost = reportById.get(m.lostReportId);
        const found = reportById.get(m.foundReportId);
        return lost?.userId === user.id || found?.userId === user.id;
      })
      .map((m) => sanitizeMatchForViewer(m, reportById.get(m.foundReportId), user));
    res.json({ matches: scoped });
  });

  app.post('/api/matches/run', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const { reportId, mode = 'algorithmic' } = req.body as {
      reportId?: string;
      mode?: 'algorithmic' | 'gemini';
    };
    const state = store.getState();

    let targetReports: ItemReport[] = [];
    if (reportId) {
      const found = state.reports.find((r) => r.id === reportId);
      if (!found) {
        res.status(404).json({ error: 'Target report not found.' });
        return;
      }
      if (user.role !== 'admin' && found.userId !== user.id) {
        res.status(403).json({ error: 'You can only run matching on your own reports.' });
        return;
      }
      targetReports = [found];
    } else if (user.role === 'admin') {
      targetReports = state.reports.filter(
        (r) =>
          r.type === 'lost' &&
          r.status !== 'resolved' &&
          r.status !== 'archived' &&
          r.verificationStatus !== 'rejected'
      );
    } else {
      targetReports = state.reports.filter(
        (r) =>
          r.userId === user.id &&
          r.status !== 'resolved' &&
          r.status !== 'archived' &&
          r.verificationStatus !== 'rejected'
      );
    }

    if (targetReports.length === 0) {
      res.status(400).json({ error: 'No active reports available to match.' });
      return;
    }

    try {
      const generatedMatches = [];

      for (const target of targetReports) {
        const oppositeType = target.type === 'lost' ? 'found' : 'lost';
        const candidates = state.reports.filter(
          (r) =>
            r.type === oppositeType &&
            r.status !== 'resolved' &&
            r.status !== 'archived' &&
            r.verificationStatus !== 'rejected'
        );
        if (candidates.length === 0) continue;

        const evaluations =
          mode === 'gemini'
            ? await evaluateMatchesWithGemini(target, candidates)
            : candidates.map((candidate) =>
                target.type === 'lost'
                  ? evaluatePairAlgorithmically(target, candidate)
                  : evaluatePairAlgorithmically(candidate, target)
              );

        for (const ev of evaluations) {
          if (ev.similarityScore < 40) continue;
          const lost = state.reports.find((r) => r.id === ev.lostReportId);
          const found = state.reports.find((r) => r.id === ev.foundReportId);
          const isDemo = Boolean(lost?.isDemo && found?.isDemo);

          const saved = store.upsertMatch({
            lostReportId: ev.lostReportId,
            foundReportId: ev.foundReportId,
            similarityScore: ev.similarityScore,
            breakdown: ev.breakdown,
            reasons: ev.reasons,
            aiSummary: ev.aiSummary,
            status: 'potential',
            engineSource: mode === 'gemini' ? 'gemini-ai' : 'nlp-algorithm',
            isDemo,
          });
          generatedMatches.push(saved);

          const hasExistingNotif = state.notifications.some(
            (n) => n.category === 'match_found' && n.relatedMatchId === saved.id
          );

          if (
            ev.similarityScore >= 65 &&
            lost &&
            !isDemo &&
            saved.status === 'potential' &&
            !hasExistingNotif
          ) {
            store.addNotification({
              userId: lost.userId,
              title: `${ev.similarityScore}% Match Found: ${lost.title}`,
              message: `A candidate found item in ${found?.building ?? 'Campus'} matched your report. Submit ownership proof for administrator verification.`,
              category: 'match_found',
              relatedMatchId: saved.id,
              relatedReportId: lost.id,
              read: false,
              isDemo: false,
            });
          }
        }
      }

      store.addActivity({
        actorName: user.name,
        actorRole: user.role,
        action: `Ran ${mode === 'gemini' ? 'Gemini AI' : 'NLP Similarity'} matching (${generatedMatches.length} pairs)`,
        targetTitle: reportId ? targetReports[0].title : 'Active Inventory',
        targetType: 'match',
        isDemo: false,
      });

      const latestState = store.getState();
      const reportById = new Map(latestState.reports.map((r) => [r.id, r]));
      const visibleMatches =
        user.role === 'admin'
          ? latestState.matches
          : latestState.matches
              .filter((m) => {
                const l = reportById.get(m.lostReportId);
                const f = reportById.get(m.foundReportId);
                return l?.userId === user.id || f?.userId === user.id;
              })
              .map((m) => sanitizeMatchForViewer(m, reportById.get(m.foundReportId), user));

      const visibleNew =
        user.role === 'admin'
          ? generatedMatches
          : generatedMatches.map((m) =>
              sanitizeMatchForViewer(m, reportById.get(m.foundReportId), user)
            );

      res.json({
        matches: visibleMatches,
        newlyEvaluated: visibleNew,
      });
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'Matching request failed.';
      res.status(502).json({ error: message });
    }
  });

  // User sends match confirmation request to Admin
  app.post('/api/matches/:id/request-confirm', requireAuth, (req: AuthedRequest, res) => {
    const matchId = String(req.params.id);
    const { note } = req.body as { note?: string };
    const match = store.getState().matches.find((m) => m.id === matchId);
    if (!match) {
      res.status(404).json({ error: 'Match not found.' });
      return;
    }
    const lost = store.getState().reports.find((r) => r.id === match.lostReportId);
    const found = store.getState().reports.find((r) => r.id === match.foundReportId);
    if (
      req.user!.role !== 'admin' &&
      lost?.userId !== req.user!.id &&
      found?.userId !== req.user!.id
    ) {
      res.status(403).json({ error: 'You cannot request confirmation for another user report.' });
      return;
    }
    const updated = store.requestMatchConfirmation(matchId, req.user!.name, note);
    res.json({
      match: updated
        ? sanitizeMatchForViewer(updated, found, req.user!)
        : null,
    });
  });

  // Ownership Claims & Proof-of-Ownership Verification endpoints
  app.get('/api/claims', requireAuth, (req: AuthedRequest, res) => {
    const user = req.user!;
    const claims = store.getState().claims;
    if (user.role === 'admin') {
      res.json({ claims });
      return;
    }
    res.json({
      claims: claims.filter((c) => c.claimantUserId === user.id),
    });
  });

  app.post('/api/claims', requireAuth, (req: AuthedRequest, res) => {
    const user = req.user!;
    const body = req.body as {
      foundReportId?: string;
      lostReportId?: string;
      matchId?: string;
      proofColorBrand?: string;
      proofIdentifyingMarks?: string;
      proofDescription?: string;
      proofLocationDetails?: string;
    };

    if (
      !body.foundReportId ||
      !body.proofColorBrand?.trim() ||
      !body.proofIdentifyingMarks?.trim() ||
      !body.proofDescription?.trim()
    ) {
      res.status(400).json({
        error:
          'Found item ID, color/brand proof, identifying marks, and detailed description are required to prove ownership.',
      });
      return;
    }

    const state = store.getState();
    const foundReport = state.reports.find(
      (r) => r.id === body.foundReportId && r.type === 'found'
    );
    if (!foundReport) {
      res.status(404).json({ error: 'Target found item report was not found.' });
      return;
    }
    if (foundReport.verificationStatus === 'rejected' || foundReport.status === 'resolved') {
      res.status(400).json({ error: 'This found item is no longer open for claims.' });
      return;
    }
    if (foundReport.userId === user.id && user.role !== 'admin') {
      res.status(400).json({ error: 'You cannot submit an ownership claim on a found report you submitted yourself.' });
      return;
    }

    if (body.lostReportId) {
      const lostReport = state.reports.find(
        (r) => r.id === body.lostReportId && r.type === 'lost'
      );
      if (!lostReport) {
        res.status(404).json({ error: 'Linked lost item report not found.' });
        return;
      }
      if (lostReport.userId !== user.id && user.role !== 'admin') {
        res.status(403).json({ error: 'You can only link your own lost item report to a claim.' });
        return;
      }
    }

    const duplicatePending = state.claims.some(
      (c) =>
        c.foundReportId === foundReport.id &&
        c.claimantUserId === user.id &&
        c.status === 'pending'
    );
    if (duplicatePending) {
      res.status(409).json({
        error: 'You already have a pending ownership claim for this found item awaiting administrator review.',
      });
      return;
    }

    const claim = store.createClaim({
      foundReportId: foundReport.id,
      lostReportId: body.lostReportId,
      matchId: body.matchId,
      claimant: user,
      proofColorBrand: body.proofColorBrand,
      proofIdentifyingMarks: body.proofIdentifyingMarks,
      proofDescription: body.proofDescription,
      proofLocationDetails: body.proofLocationDetails,
    });

    res.status(201).json({ claim });
  });

  app.patch(
    '/api/admin/claims/:id/verify',
    requireAuth,
    requireAdmin,
    (req: AuthedRequest, res) => {
      const claimId = String(req.params.id);
      const { status, adminNotes } = req.body as {
        status?: ClaimStatus;
        adminNotes?: string;
      };
      if (status !== 'approved' && status !== 'rejected') {
        res.status(400).json({ error: 'Claim decision must be approved or rejected.' });
        return;
      }
      const updated = store.verifyClaim(claimId, status, req.user!.name, adminNotes);
      if (!updated) {
        res.status(404).json({ error: 'Claim record not found.' });
        return;
      }
      res.json({ claim: updated });
    }
  );

  // Only Admin can approve, reject, or resolve matches
  app.patch(
    '/api/matches/:id/status',
    requireAuth,
    requireAdmin,
    (req: AuthedRequest, res) => {
      const matchId = String(req.params.id);
      const { status } = req.body as {
        status?: 'potential' | 'confirmed' | 'rejected' | 'resolved';
      };
      if (!status || !['potential', 'confirmed', 'rejected', 'resolved'].includes(status)) {
        res.status(400).json({ error: 'Invalid match status.' });
        return;
      }

      const match = store.getState().matches.find((m) => m.id === matchId);
      if (!match) {
        res.status(404).json({ error: 'Match not found.' });
        return;
      }

      const updated = store.updateMatchStatus(matchId, status, req.user!.name);
      res.json({ match: updated });
    }
  );

  // Notifications & Activities
  app.get('/api/notifications', requireAuth, (req: AuthedRequest, res) => {
    const user = req.user!;
    const state = store.getState();
    const items = state.notifications.filter(
      (n) => user.role === 'admin' || n.userId === user.id
    );
    res.json({ notifications: items });
  });

  app.patch('/api/notifications/:id/read', requireAuth, (req: AuthedRequest, res) => {
    const notif = store
      .getState()
      .notifications.find((n) => n.id === String(req.params.id));
    if (!notif) {
      res.status(404).json({ error: 'Notification not found.' });
      return;
    }
    if (req.user!.role !== 'admin' && notif.userId !== req.user!.id) {
      res.status(403).json({ error: 'You cannot modify another user notification.' });
      return;
    }
    store.markNotificationRead(notif.id);
    res.json({ ok: true });
  });

  app.post('/api/notifications/read-all', requireAuth, (req: AuthedRequest, res) => {
    store.markAllNotificationsRead(req.user!.id, req.user!.role);
    res.json({ ok: true });
  });

  app.delete('/api/notifications/:id', requireAuth, (req: AuthedRequest, res) => {
    const notif = store
      .getState()
      .notifications.find((n) => n.id === String(req.params.id));
    if (!notif) {
      res.status(404).json({ error: 'Notification not found.' });
      return;
    }
    if (req.user!.role !== 'admin' && notif.userId !== req.user!.id) {
      res.status(403).json({ error: 'You cannot delete another user notification.' });
      return;
    }
    store.deleteNotification(notif.id);
    res.json({ ok: true });
  });

  app.get('/api/activities', requireAuth, (req: AuthedRequest, res) => {
    const user = req.user!;
    const activities = store.getState().activities;
    if (user.role === 'admin') {
      res.json({ activities });
      return;
    }
    // Users only see their own logged actions
    res.json({
      activities: activities.filter((a) => a.actorName === user.name),
    });
  });

  // Admin Console Routes (strictly protected by requireAuth + requireAdmin)
  app.get('/api/admin/users', requireAuth, requireAdmin, (_req, res) => {
    const users = store.getState().users.map((u) => store.sanitizeUser(u));
    res.json({ users });
  });

  app.patch('/api/admin/users/:id/role', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const { role } = req.body as { role?: UserRole };
    if (role !== 'user' && role !== 'admin') {
      res.status(400).json({ error: 'Role must be user or admin.' });
      return;
    }
    const targetId = String(req.params.id);
    if (targetId === req.user!.id && role !== 'admin') {
      res.status(400).json({ error: 'You cannot demote your own active admin session.' });
      return;
    }
    const updated = store.updateUserRole(targetId, role, req.user!.name);
    if (!updated) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    res.json({ user: updated });
  });

  app.patch('/api/admin/users/:id/status', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const { active } = req.body as { active?: boolean };
    if (typeof active !== 'boolean') {
      res.status(400).json({ error: 'Active boolean flag is required.' });
      return;
    }
    const targetId = String(req.params.id);
    if (targetId === req.user!.id && !active) {
      res.status(400).json({ error: 'You cannot deactivate your own active admin account.' });
      return;
    }
    const updated = store.updateUserStatus(targetId, active, req.user!.name);
    if (!updated) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    res.json({ user: updated });
  });

  app.patch('/api/admin/reports/:id/verify', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const { verificationStatus, rejectionReason } = req.body as {
      verificationStatus?: VerificationStatus;
      rejectionReason?: string;
    };
    if (
      !verificationStatus ||
      !['pending_review', 'verified', 'rejected'].includes(verificationStatus)
    ) {
      res.status(400).json({ error: 'Invalid verification status.' });
      return;
    }
    const updated = store.verifyReport(
      String(req.params.id),
      verificationStatus,
      req.user!.name,
      rejectionReason
    );
    if (!updated) {
      res.status(404).json({ error: 'Report not found.' });
      return;
    }
    res.json({ report: updated });
  });

  app.patch('/api/admin/reports/:id/status', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const { status } = req.body as { status?: ReportStatus };
    if (!status || !['pending', 'matched', 'resolved', 'archived'].includes(status)) {
      res.status(400).json({ error: 'Invalid report status.' });
      return;
    }
    const updated = store.updateReport(String(req.params.id), { status });
    if (!updated) {
      res.status(404).json({ error: 'Report not found.' });
      return;
    }
    store.addActivity({
      actorName: req.user!.name,
      actorRole: 'admin',
      action: `Updated report status to ${status}`,
      targetTitle: updated.title,
      targetType: updated.type,
      isDemo: updated.isDemo,
    });
    res.json({ report: updated });
  });

  app.post('/api/admin/categories', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const { name, description } = req.body as { name?: string; description?: string };
    if (!name?.trim()) {
      res.status(400).json({ error: 'Category name is required.' });
      return;
    }
    const exists = store
      .getState()
      .categories.some((c) => c.name.toLowerCase() === name.trim().toLowerCase());
    if (exists) {
      res.status(409).json({ error: 'Category with this name already exists.' });
      return;
    }
    const category = store.addCategory(
      { name, description: description || '' },
      req.user!.name
    );
    res.status(201).json({ category });
  });

  app.patch('/api/admin/categories/:id', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const { name, description, active } = req.body as {
      name?: string;
      description?: string;
      active?: boolean;
    };
    const category = store.updateCategory(
      String(req.params.id),
      { name, description, active },
      req.user!.name
    );
    if (!category) {
      res.status(404).json({ error: 'Category not found.' });
      return;
    }
    res.json({ category });
  });

  app.delete('/api/admin/categories/:id', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const ok = store.deleteCategory(String(req.params.id), req.user!.name);
    if (!ok) {
      res.status(404).json({ error: 'Category not found.' });
      return;
    }
    res.json({ ok: true });
  });

  app.post('/api/admin/demo/clear', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    store.clearDemoData(req.user!.id);
    res.json({ ok: true });
  });

  app.post('/api/admin/demo/restore', requireAuth, requireAdmin, (_req, res) => {
    store.restoreDemoData();
    res.json({ ok: true });
  });

  // Real Java Spring Boot Source Code Reader (reads actual files from src/main)
  app.get('/api/java-sources', (_req, res) => {
    const specs = [
      {
        id: 'MainApplication.java',
        title: 'MainApplication.java',
        fileName: 'MainApplication.java',
        relativePath: 'src/main/java/com/tracegrid/MainApplication.java',
        language: 'java',
        group: 'Application Entry',
        explanation:
          'Main Spring Boot entry class annotated with @SpringBootApplication. It starts the embedded server, scans controllers, services, and JPA repositories.',
      },
      {
        id: 'UserController.java',
        title: 'UserController.java',
        fileName: 'UserController.java',
        relativePath: 'src/main/java/com/tracegrid/controller/UserController.java',
        language: 'java',
        group: 'User Module',
        explanation:
          'REST controller handling user registration (/api/auth/register), role-portal login (/api/auth/login), profile updates (/api/auth/profile), current user info (/api/auth/me), and logout.',
      },
      {
        id: 'UserService.java',
        title: 'UserService.java',
        fileName: 'UserService.java',
        relativePath: 'src/main/java/com/tracegrid/service/UserService.java',
        language: 'java',
        group: 'User Module',
        explanation:
          'Service layer implementing BCrypt password hashing, strict USER registration, portal-type verification (User vs Admin login), account active enforcement, and session token creation.',
      },
      {
        id: 'User.java',
        title: 'User.java',
        fileName: 'User.java',
        relativePath: 'src/main/java/com/tracegrid/entity/User.java',
        language: 'java',
        group: 'User Module',
        explanation:
          'JPA entity mapped to the MySQL users table storing name, email, hashed password, role (USER or ADMIN), active status flag, and department.',
      },
      {
        id: 'LostItemController.java',
        title: 'LostItemController.java',
        fileName: 'LostItemController.java',
        relativePath: 'src/main/java/com/tracegrid/controller/LostItemController.java',
        language: 'java',
        group: 'Lost Item Module',
        explanation:
          'REST controller providing endpoints to report, list, search, update, upload photos, and delete lost items.',
      },
      {
        id: 'LostItemService.java',
        title: 'LostItemService.java',
        fileName: 'LostItemService.java',
        relativePath: 'src/main/java/com/tracegrid/service/LostItemService.java',
        language: 'java',
        group: 'Lost Item Module',
        explanation:
          'Business logic for creating, searching, editing, and deleting lost item records while enforcing reporter ownership or administrator permissions.',
      },
      {
        id: 'LostItem.java',
        title: 'LostItem.java',
        fileName: 'LostItem.java',
        relativePath: 'src/main/java/com/tracegrid/entity/LostItem.java',
        language: 'java',
        group: 'Lost Item Module',
        explanation:
          'JPA entity mapped to the MySQL lost_items table storing item details, recovery status, and admin verification status (PENDING_REVIEW, VERIFIED, REJECTED).',
      },
      {
        id: 'FoundItemController.java',
        title: 'FoundItemController.java',
        fileName: 'FoundItemController.java',
        relativePath: 'src/main/java/com/tracegrid/controller/FoundItemController.java',
        language: 'java',
        group: 'Found Item Module',
        explanation:
          'REST controller providing endpoints to log, search, edit, upload images, and remove found item records.',
      },
      {
        id: 'FoundItemService.java',
        title: 'FoundItemService.java',
        fileName: 'FoundItemService.java',
        relativePath: 'src/main/java/com/tracegrid/service/FoundItemService.java',
        language: 'java',
        group: 'Found Item Module',
        explanation:
          'Service class handling validation, persistence, search queries, verification initialization, and activity logging for found items.',
      },
      {
        id: 'FoundItem.java',
        title: 'FoundItem.java',
        fileName: 'FoundItem.java',
        relativePath: 'src/main/java/com/tracegrid/entity/FoundItem.java',
        language: 'java',
        group: 'Found Item Module',
        explanation:
          'JPA entity mapped to the MySQL found_items table storing found item details, custody location, recovery status, and admin verification state.',
      },
      {
        id: 'MatchingService.java',
        title: 'MatchingService.java',
        fileName: 'MatchingService.java',
        relativePath: 'src/main/java/com/tracegrid/service/MatchingService.java',
        language: 'java',
        group: 'Matching Module',
        explanation:
          'Implements the Java similarity algorithm comparing lost and found items by name (28%), description (30%), category (16%), location (16%), and date (10%), plus user confirmation requests and admin approval.',
      },
      {
        id: 'MatchingController.java',
        title: 'MatchingController.java',
        fileName: 'MatchingController.java',
        relativePath: 'src/main/java/com/tracegrid/controller/MatchingController.java',
        language: 'java',
        group: 'Matching Module',
        explanation:
          'REST controller exposing strictly owner/admin-scoped match listings with privacy masking, similarity engine execution, and @PreAuthorize ADMIN-only match approval/rejection.',
      },
      {
        id: 'ClaimController.java',
        title: 'ClaimController.java',
        fileName: 'ClaimController.java',
        relativePath: 'src/main/java/com/tracegrid/controller/ClaimController.java',
        language: 'java',
        group: 'Claim Verification Module',
        explanation:
          'REST controller allowing claimants to submit ownership proof for found items, track their own claim statuses, and restricting claim approval/rejection to ADMIN users.',
      },
      {
        id: 'ClaimService.java',
        title: 'ClaimService.java',
        fileName: 'ClaimService.java',
        relativePath: 'src/main/java/com/tracegrid/service/ClaimService.java',
        language: 'java',
        group: 'Claim Verification Module',
        explanation:
          'Service layer managing proof-of-ownership validation, duplicate pending claim checks, admin approval/rejection workflows, match status updates, and claimant notifications.',
      },
      {
        id: 'Claim.java',
        title: 'Claim.java',
        fileName: 'Claim.java',
        relativePath: 'src/main/java/com/tracegrid/entity/Claim.java',
        language: 'java',
        group: 'Claim Verification Module',
        explanation:
          'JPA entity mapped to the MySQL claims table storing ownership proof attributes, claim status (PENDING, APPROVED, REJECTED), and administrator verification metadata.',
      },
      {
        id: 'ItemImageController.java',
        title: 'ItemImageController.java',
        fileName: 'ItemImageController.java',
        relativePath: 'src/main/java/com/tracegrid/controller/ItemImageController.java',
        language: 'java',
        group: 'Security & Media Module',
        explanation:
          'Authenticated media controller that verifies owner or ADMIN permissions and path confinement before serving private uploaded item images.',
      },
      {
        id: 'AdminController.java',
        title: 'AdminController.java',
        fileName: 'AdminController.java',
        relativePath: 'src/main/java/com/tracegrid/controller/AdminController.java',
        secondaryPath: 'src/main/java/com/tracegrid/config/SecurityConfig.java',
        secondaryFileName: 'SecurityConfig.java',
        language: 'java',
        group: 'Admin Module',
        explanation:
          'REST controller protected with @PreAuthorize("hasRole(\'ADMIN\')") for user activation/deactivation, role assignment, report verification, category CRUD, analytics, and audit logs, paired with SecurityConfig.java.',
      },
      {
        id: 'DatabaseConfig.java',
        title: 'Database Configuration',
        fileName: 'DatabaseConfig.java',
        relativePath: 'src/main/java/com/tracegrid/config/DatabaseConfig.java',
        secondaryPath: 'src/main/resources/schema.sql',
        secondaryFileName: 'schema.sql',
        language: 'java',
        group: 'Database & Config',
        explanation:
          'Configures the MySQL DataSource bean, enables Spring Data JPA repositories, and pairs with schema.sql to define MySQL tables including claims and foreign keys.',
      },
      {
        id: 'application.properties',
        title: 'application.properties',
        fileName: 'application.properties',
        relativePath: 'src/main/resources/application.properties',
        language: 'properties',
        group: 'Database & Config',
        explanation:
          'Spring Boot configuration file defining server port, MySQL JDBC connection URL, Hibernate JPA dialect, and file upload size limits.',
      },
    ];

    const files = specs.map((spec) => {
      const absPath = path.resolve(ROOT_DIR, spec.relativePath);
      const code = fs.existsSync(absPath)
        ? fs.readFileSync(absPath, 'utf-8')
        : '// Source file not found.';

      let secondaryCode: string | undefined;
      if (spec.secondaryPath) {
        const secAbs = path.resolve(ROOT_DIR, spec.secondaryPath);
        if (fs.existsSync(secAbs)) {
          secondaryCode = fs.readFileSync(secAbs, 'utf-8');
        }
      }

      return {
        ...spec,
        code,
        secondaryCode,
      };
    });

    res.json({ files });
  });

  // Ensure unknown /api/* routes return JSON 404 instead of falling through to SPA HTML
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Vite integration in dev vs static serving in prod
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vitePromise = createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });

    app.use(async (req, res, next) => {
      try {
        const vite = await vitePromise;
        vite.middlewares(req, res, next);
      } catch (err) {
        next(err);
      }
    });

    app.listen(PORT, HOST, () => {
      console.log(`TraceGrid AI server running on http://${HOST}:${PORT}`);
    });

    await vitePromise;
  } else {
    const distDir = path.resolve(ROOT_DIR, 'dist');
    app.use(express.static(distDir));
    app.use(['/assets', '/src/assets'], (_req, res) => {
      res.status(404).json({ error: 'Static asset not found.' });
    });
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });

    app.listen(PORT, HOST, () => {
      console.log(`TraceGrid AI server running on http://${HOST}:${PORT}`);
    });
  }
}

startServer().catch((error) => {
  console.error('Failed to start TraceGrid AI server:', error);
  process.exit(1);
});
