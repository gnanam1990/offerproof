/** Database schema, migrations and repositories. */
export const PACKAGE_NAME = '@offerproof/db';
export { inTransaction, migrate, openDatabase, type Database } from './database.js';
export { createRepositories, type Repositories, type StoredDocument } from './repositories.js';
