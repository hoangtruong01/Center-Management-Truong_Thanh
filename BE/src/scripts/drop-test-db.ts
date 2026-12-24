import { MongoClient } from 'mongodb';
import * as dotenv from 'dotenv';
import {
  DEFAULT_MONGO_DB,
  WriteMode,
  appDataCollections,
  dropTestDbRefusal,
  describeScriptError,
  parseWriteFlags,
  resolveWriteMode,
} from './script-guards';

/**
 * Xoá database "test" thừa (sinh ra khi từng chạy app với URI không ghi tên database).
 *   npm run drop-test-db                            # chạy thử: chỉ báo database "test" có hay không
 *   npm run drop-test-db -- --apply --confirm test  # xoá thật
 * Từ chối khi chính app đang dùng "test": MONGODB_URI không ghi tên database, hoặc ghi "test".
 * Từ chối khi "test" có collection của app (users, classes...): có thể là database thật của môi trường
 * khác, ví dụ production dùng chung cluster mà URI không ghi tên database.
 * Không in chuỗi kết nối.
 */

export interface DropTestDbResult {
  mode: WriteMode;
  existed: boolean;
  dropped: boolean;
}

function printDatabases(
  title: string,
  databases: { name: string; sizeOnDisk?: number }[],
) {
  console.log(`\n📋 ${title}:`);
  databases.forEach((db) => {
    const size = db.sizeOnDisk ?? 0;
    console.log(`  - ${db.name} (${(size / 1024 / 1024).toFixed(2)} MB)`);
  });
}

export async function runDropTestDb(
  client: MongoClient,
  options: { apply: boolean },
): Promise<DropTestDbResult> {
  const mode: WriteMode = options.apply ? 'apply' : 'dry-run';
  // Lớp chặn thứ hai, hỏi chính driver: database mặc định của kết nối là "test" thì đó là database của app.
  if (client.db().databaseName.toLowerCase() === DEFAULT_MONGO_DB) {
    throw new Error(
      'Database mặc định của kết nối là "test", cũng là database của app. Không xoá.',
    );
  }

  const adminDb = client.db().admin();
  const dbList = await adminDb.listDatabases();
  printDatabases('Current databases', dbList.databases);

  const existed = dbList.databases.some((db) => db.name === DEFAULT_MONGO_DB);
  if (!existed) {
    console.log('\n✅ "test" database does not exist');
    return { mode, existed, dropped: false };
  }

  const collections = await client
    .db(DEFAULT_MONGO_DB)
    .listCollections({}, { nameOnly: true })
    .toArray();
  const appData = appDataCollections(collections.map((c) => c.name));
  if (appData.length) {
    throw new Error(
      `Database "test" có collection của app (${appData.join(', ')}), có thể là database thật của môi trường khác ` +
        '(ví dụ production dùng URI không ghi tên database). Không xoá. Kiểm tay rồi xoá bằng mongosh nếu chắc chắn.',
    );
  }

  if (!options.apply) {
    console.log(
      '\nCHẠY THỬ: database "test" sẽ bị xoá. Xoá thật: npm run drop-test-db -- --apply --confirm test',
    );
    return { mode, existed, dropped: false };
  }

  console.log('\n🗑️ Dropping "test" database...');
  await client.db(DEFAULT_MONGO_DB).dropDatabase();
  console.log('✅ "test" database dropped successfully!');

  const newDbList = await adminDb.listDatabases();
  printDatabases('Databases after cleanup', newDbList.databases);
  return { mode, existed, dropped: true };
}

async function main() {
  dotenv.config();
  let apply: boolean;
  try {
    // Xoá thật phải gõ đúng tên database sẽ xoá: --apply --confirm test
    apply =
      resolveWriteMode(
        parseWriteFlags(process.argv.slice(2)),
        DEFAULT_MONGO_DB,
        'npm run drop-test-db --',
      ) === 'apply';
  } catch (error) {
    console.error(`❌ ${(error as Error).message}`);
    process.exitCode = 1;
    return;
  }
  const uri = process.env.MONGODB_URI;
  const refusal = dropTestDbRefusal(uri);
  if (refusal || !uri) {
    console.error(`❌ ${refusal}`);
    process.exitCode = 1;
    return;
  }

  // Tạo client trong try: driver kiểm URI ngay trong constructor (tuỳ chọn lạ, tên đăng nhập có ký tự
  // chưa mã hoá...) và lỗi đó cũng phải đi qua describeScriptError.
  let client: MongoClient | undefined;
  try {
    client = new MongoClient(uri);
    await client.connect();
    console.log(
      `✅ Connected to MongoDB | Chế độ: ${apply ? 'XOÁ THẬT' : 'CHẠY THỬ (chỉ đọc)'}`,
    );
    await runDropTestDb(client, { apply });
  } catch (error) {
    console.error('❌ Error:', describeScriptError(error, uri));
    process.exitCode = 1;
  } finally {
    if (client) {
      await client.close();
      console.log('\n👋 Disconnected from MongoDB');
    }
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(
      '❌ Error:',
      describeScriptError(error, process.env.MONGODB_URI),
    );
    process.exitCode = 1;
  });
}
