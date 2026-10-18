import dotenv from 'dotenv';
import path from 'node:path';
import { SERVER_ROOT } from './paths.js';

// Loaded before the database / settings modules so env vars are in place
// no matter which directory the process was started from.
dotenv.config({ path: path.join(SERVER_ROOT, '.env') });
