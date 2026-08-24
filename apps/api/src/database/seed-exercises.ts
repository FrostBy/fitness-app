import { readFileSync, existsSync, mkdirSync, copyFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { config } from 'dotenv';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { sql } from 'drizzle-orm';
import { exercise } from './schema';

config({ path: resolve(__dirname, '../../../../.env') });

interface DatasetExercise {
  id: string;
  name: string;
  category?: string;
  body_part?: string;
  equipment?: string;
  target?: string;
  muscle_group?: string;
  secondary_muscles?: string[];
  instruction_steps?: Record<string, string[]>;
  media_id?: string;
}

type Measure = 'reps' | 'seconds' | 'meters';
function deriveMeasure(category: string | undefined): Measure {
  // The dataset has no explicit unit; cardio is time-based, everything else reps.
  // The trainer can change this per exercise afterwards.
  return category === 'cardio' ? 'seconds' : 'reps';
}

const DATASET_DIR = resolve(__dirname, '../../../../exercises-dataset-main');
const STATIC_DIR = resolve(__dirname, '../../static/exercises');

/** Equipment classes that carry no external load → bodyweight (no weight controls in plans). */
const BODYWEIGHT_EQUIPMENT = new Set([
  'body weight',
  'assisted',
  'band',
  'resistance band',
  'stability ball',
  'bosu ball',
  'roller',
  'wheel roller',
  'rope',
]);
/** Default starting load (x10 kg) for weighted exercises — the trainer adapts it per client. */
const DEFAULT_WEIGHT_X10 = 200;

function deriveWeightX10(equipment: string | undefined, category: string | undefined): number | null {
  const eq = (equipment ?? '').toLowerCase();
  if (!eq || BODYWEIGHT_EQUIPMENT.has(eq) || category === 'cardio') return null;
  return DEFAULT_WEIGHT_X10;
}

async function main(): Promise<void> {
  const jsonPath = resolve(DATASET_DIR, 'data/exercises.json');
  if (!existsSync(jsonPath)) {
    throw new Error(`Dataset not found at ${jsonPath}`);
  }

  const records = JSON.parse(readFileSync(jsonPath, 'utf-8')) as DatasetExercise[];
  console.log(`Loaded ${records.length} exercises from dataset`);

  // Pre-translated Russian names; falls back to English when absent.
  const namesRuPath = resolve(__dirname, 'exercise-names-ru.json');
  const namesRu: Record<string, string> = existsSync(namesRuPath)
    ? (JSON.parse(readFileSync(namesRuPath, 'utf-8')) as Record<string, string>)
    : {};

  mkdirSync(resolve(STATIC_DIR, 'images'), { recursive: true });
  mkdirSync(resolve(STATIC_DIR, 'videos'), { recursive: true });

  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const db = drizzle(pool, { schema: { exercise } });

  await db.execute(sql`DELETE FROM ${exercise} WHERE ${exercise.ownerTrainerId} IS NULL`);

  let copied = 0;
  const rows = records.map((record) => {
    const mediaId = record.media_id;
    let imageUrl: string | null = null;
    let gifUrl: string | null = null;

    if (mediaId) {
      const base = `${record.id}-${mediaId}`;
      const srcJpg = resolve(DATASET_DIR, 'images', `${base}.jpg`);
      const srcGif = resolve(DATASET_DIR, 'videos', `${base}.gif`);
      if (existsSync(srcJpg)) {
        copyFileSync(srcJpg, resolve(STATIC_DIR, 'images', `${base}.jpg`));
        imageUrl = `/static/exercises/images/${base}.jpg`;
        copied++;
      }
      if (existsSync(srcGif)) {
        copyFileSync(srcGif, resolve(STATIC_DIR, 'videos', `${base}.gif`));
        gifUrl = `/static/exercises/videos/${base}.gif`;
      }
    }

    return {
      sourceId: record.id,
      ownerTrainerId: null,
      name: record.name,
      nameI18n: { en: record.name, ru: namesRu[record.id] ?? record.name },
      bodyPart: record.body_part ?? record.category ?? null,
      category: record.category ?? null,
      equipment: record.equipment ?? null,
      target: record.target ?? null,
      muscleGroup: record.muscle_group ?? null,
      secondaryMuscles: record.secondary_muscles ?? [],
      measure: deriveMeasure(record.category),
      instructions: record.instruction_steps?.ru ?? record.instruction_steps?.en ?? [],
      instructionsI18n: record.instruction_steps ?? {},
      imageUrl,
      gifUrl,
      baseWeightKg: deriveWeightX10(record.equipment, record.category),
    };
  });

  const CHUNK = 500;
  for (let i = 0; i < rows.length; i += CHUNK) {
    await db.insert(exercise).values(rows.slice(i, i + CHUNK));
    console.log(`Inserted ${Math.min(i + CHUNK, rows.length)}/${rows.length}`);
  }

  console.log(`Done. ${rows.length} exercises seeded, ${copied} media files copied.`);
  await pool.end();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
