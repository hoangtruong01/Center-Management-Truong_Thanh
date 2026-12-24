const mongoose = require('mongoose');

// Đọc chuỗi kết nối từ biến môi trường, KHÔNG ghi vào code.
// Mặc định CHẠY THỬ: chỉ đếm số payment sẽ được bổ sung, không ghi gì.
//   node --env-file=.env backfill-payments.js
// Ghi thật (gõ đúng tên database đang kết nối):
//   node --env-file=.env backfill-payments.js --apply --confirm <tên database>
// Script chỉ in số lượng, không in mã hay dữ liệu của payment/học sinh.
const COMMAND = 'node --env-file=.env backfill-payments.js';

function parseArgs(argv) {
  const i = argv.indexOf('--confirm');
  const next = i >= 0 ? argv[i + 1] : undefined;
  return {
    apply: argv.includes('--apply'),
    confirm: next !== undefined && !next.startsWith('--') ? next : undefined,
  };
}

function hideUri(text) {
  return String(text).replace(/mongodb(?:\+srv)?:\/\/[^\s'"`]+/gi, 'mongodb://<ẩn>');
}

// Lỗi của driver/Mongoose có thể chứa nguyên chuỗi kết nối hoặc tên máy: chỉ in tên và mã lỗi.
// Lỗi mạng/DNS của Node (querySrv ENOTFOUND, connect ECONNREFUSED...): thông báo có tên máy chủ.
function isNetworkError(err) {
  return (
    typeof err.syscall === 'string' ||
    typeof err.hostname === 'string' ||
    (typeof err.code === 'string' && /^E[A-Z]+$/.test(err.code))
  );
}

function describeError(err, uri) {
  const name = err && err.name ? String(err.name) : '';
  if (err && (/^Mongo/.test(name) || isNetworkError(err))) {
    const code = err.code !== undefined ? ` (mã ${err.code})` : '';
    return `${name}${code}. Không in chi tiết vì có thể chứa chuỗi kết nối; kiểm MONGODB_URI và mạng.`;
  }
  let text = String(err && err.message ? err.message : err);
  if (uri) text = text.split(uri).join('mongodb://<ẩn>');
  return hideUri(text);
}

async function run(uri, args) {
  console.log("Connecting to MongoDB...");
  await mongoose.connect(uri);
  try {
    const db = mongoose.connection.db;
    const dbName = db.databaseName;
    if (args.apply && (!dbName || args.confirm !== dbName)) {
      console.error(`Ghi thật cần xác nhận tên database: ${COMMAND} --apply --confirm ${dbName}`);
      process.exitCode = 1;
      return;
    }
    console.log(`Database: ${dbName} | Chế độ: ${args.apply ? 'GHI THẬT' : 'CHẠY THỬ (chỉ đọc)'}`);

    const Payment = db.collection('payments');
    const User = db.collection('users');
    const Branch = db.collection('branches');
    const Request = db.collection('studentpaymentrequests');

    // 1. Find payments missing metadata
    // Check missing branchId OR missing subjectName
    const query = {
      $or: [
        { branchId: { $exists: false } },
        { branchId: null },
        { subjectName: { $exists: false } },
        { subjectName: null }
      ]
    };

    const paymentsToFix = await Payment.find(query).toArray();
    console.log(`Found ${paymentsToFix.length} payments to backfill metadata.`);

    let toUpdate = 0;
    let updatedCount = 0;
    let branchFixes = 0;
    let subjectFixes = 0;
    let unresolved = 0;

    for (const p of paymentsToFix) {
      const updates = {};
      let needsUpdate = false;

      // --- 1. Fix Branch ---
      if (!p.branchId) {
          if (p.studentId) {
            const student = await User.findOne({ _id: p.studentId });
            if (student && student.branchId) {
                const branch = await Branch.findOne({ _id: student.branchId });
                updates.branchId = student.branchId;
                updates.branchName = branch ? branch.name : 'Unknown';
                needsUpdate = true;
                branchFixes++;
            }
          }
      }

      // --- 2. Fix Subject ---
      if (!p.subjectName) {
          if (p.requestIds && p.requestIds.length > 0) {
              const pRequests = await Request.find({ _id: { $in: p.requestIds } }).toArray();
              const subjects = pRequests
                  .map(r => r.classSubject)
                  .filter(s => s); // filter null/empty

              if (subjects.length > 0) {
                  updates.subjectName = [...new Set(subjects)].join(', ');
                  needsUpdate = true;
                  subjectFixes++;
              }
          }
      }

      // --- Execute Update ---
      if (needsUpdate) {
          toUpdate++;
          if (args.apply) {
              await Payment.updateOne(
                  { _id: p._id },
                  { $set: updates }
              );
              updatedCount++;
          }
      } else {
          unresolved++;
      }
    }

    console.log(
      `Sẽ bổ sung: ${toUpdate} payment (chi nhánh: ${branchFixes}, môn học: ${subjectFixes}) | không đủ dữ liệu để bổ sung: ${unresolved}`,
    );
    if (args.apply) {
      console.log(`Backfill Complete. Updated ${updatedCount}/${paymentsToFix.length} payments.`);
    } else {
      console.log(`CHẠY THỬ, chưa ghi gì. Ghi thật: ${COMMAND} --apply --confirm ${dbName}`);
    }
  } finally {
    await mongoose.disconnect();
    console.log("Disconnected.");
  }
}

if (require.main === module) {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error(`Thiếu MONGODB_URI. Chạy: ${COMMAND}`);
    process.exit(1);
  }
  run(uri, parseArgs(process.argv.slice(2))).catch((err) => {
    console.error("Error:", describeError(err, uri));
    process.exitCode = 1;
  });
}

module.exports = { parseArgs, hideUri, describeError };
