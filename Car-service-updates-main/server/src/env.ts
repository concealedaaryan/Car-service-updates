import dotenv from 'dotenv';
import path from 'node:path';
import { SERVER_ROOT } from './paths.js';

// Loaded before the database / settings modules so env vars are in place
// no matter which directory the process was started from.
// Set DSU_NO_DOTENV=1 (the test suite does) to start without server/.env.
if (!process.env.DSU_NO_DOTENV) dotenv.config({ path: path.join(SERVER_ROOT, '.env') });
