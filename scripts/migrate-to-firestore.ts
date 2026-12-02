import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_DATA_FILE,
  createFirestoreClient,
  normalizeBoardState,
  resolveFirestoreConfig,
  stripUndefinedDeep,
} from '../src/server/stateRepository.ts';
import type { BoardState } from '../src/types/board.ts';

export type MigrationAction = 'migrate' | 'skip_newer_remote' | 'skip_remote_modified' | 'skip_in_sync';

export interface MigrationDecision {
  action: MigrationAction;
  reason: string;
}

export interface MigrationCliArgs {
  filePath: string;
  dryRun: boolean;
  force: boolean;
}

export function parseMigrationArgs(argv: string[]): MigrationCliArgs {
  let filePath = DEFAULT_DATA_FILE;
  let dryRun = false;
  let force = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--force') {
      force = true;
    } else if (arg === '--file') {
      const next = argv[i + 1];
      if (!next) {
        throw new Error('Missing path value after --file');
      }
      filePath = path.resolve(next);
      i += 1;
    } else if (arg.startsWith('--file=')) {
      filePath = path.resolve(arg.slice('--file='.length));
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return { filePath, dryRun, force };
}

export function evaluateMigrationDecision(
  localState: BoardState,
  remoteState: BoardState | null,
  force = false
): MigrationDecision {
  if (!remoteState) {
    return {
      action: 'migrate',
      reason: 'Target Firestore document does not exist yet.',
    };
  }

  if (force) {
    return {
      action: 'migrate',
      reason: '--force specified; overwriting existing Firestore document.',
    };
  }

  const localUpdatedAt = localState.updatedAt ?? 0;
  const remoteUpdatedAt = remoteState.updatedAt ?? 0;

  if (remoteUpdatedAt > localUpdatedAt) {
    return {
      action: 'skip_newer_remote',
      reason: `Firestore already has newer data (remote updatedAt=${remoteUpdatedAt} > local updatedAt=${localUpdatedAt}).`,
    };
  }

  if (remoteState.isUserModified && !localState.isUserModified) {
    return {
      action: 'skip_remote_modified',
      reason:
        'Firestore document is marked as user-modified whereas local board-state.json is unmodified.',
    };
  }

  if (
    remoteUpdatedAt === localUpdatedAt &&
    Boolean(remoteState.isUserModified) === Boolean(localState.isUserModified)
  ) {
    return {
      action: 'skip_in_sync',
      reason: `Firestore already matches local updatedAt=${localUpdatedAt}.`,
    };
  }

  return {
    action: 'migrate',
    reason: `Local state is newer (local updatedAt=${localUpdatedAt} > remote updatedAt=${remoteUpdatedAt}).`,
  };
}

export function loadLocalBoardStateFile(filePath: string): BoardState {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Local board state file not found: ${filePath}`);
  }
  const rawText = fs.readFileSync(filePath, 'utf-8');
  const parsed = JSON.parse(rawText) as unknown;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`Invalid board state JSON object in ${filePath}`);
  }
  return stripUndefinedDeep(normalizeBoardState(parsed));
}

async function runMigration(): Promise<void> {
  const { filePath, dryRun, force } = parseMigrationArgs(process.argv.slice(2));
  const localState = loadLocalBoardStateFile(filePath);
  const config = resolveFirestoreConfig();
  const dbLabel = config.databaseId || '(default)';
  const targetLabel = `firestore://${dbLabel}/${config.collection}/${config.docId}`;

  console.log(
    `[Migrate] Source: ${filePath} (announcements=${localState.announcements.length}, videos=${localState.videos.length}, updatedAt=${localState.updatedAt ?? 0}, isUserModified=${Boolean(localState.isUserModified)})`
  );
  console.log(`[Migrate] Target: ${targetLabel} (dryRun=${dryRun}, force=${force})`);

  const firestore = createFirestoreClient(config);
  const docRef = firestore.collection(config.collection).doc(config.docId);

  try {
    if (dryRun) {
      const snap = await docRef.get();
      const remoteState = snap.exists ? normalizeBoardState(snap.data()) : null;
      const decision = evaluateMigrationDecision(localState, remoteState, force);
      console.log(`[Migrate][dry-run] Decision: ${decision.action} — ${decision.reason}`);
      return;
    }

    const decision = await firestore.runTransaction(async (tx) => {
      const snap = await tx.get(docRef);
      const remoteState = snap.exists ? normalizeBoardState(snap.data()) : null;
      const result = evaluateMigrationDecision(localState, remoteState, force);
      if (result.action === 'migrate') {
        tx.set(docRef, stripUndefinedDeep(localState));
      }
      return result;
    });

    console.log(`[Migrate] Result: ${decision.action} — ${decision.reason}`);
  } finally {
    await firestore.terminate();
  }
}

const invokedDirectly =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1] &&
  path.resolve(process.argv[1]).endsWith(path.normalize('scripts/migrate-to-firestore.ts'));

if (invokedDirectly) {
  runMigration().catch((error) => {
    console.error('[Migrate] Migration failed:', error);
    process.exit(1);
  });
}
