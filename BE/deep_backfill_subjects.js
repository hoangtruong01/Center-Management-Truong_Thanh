const mongoose = require('mongoose');
// Đọc chuỗi kết nối từ biến môi trường, KHÔNG ghi vào code.
// Mặc định CHẠY THỬ: chỉ đếm số payment sẽ được bổ sung tên môn, không ghi gì.
//   node --env-file=.env deep_backfill_subjects.js
// Ghi thật (gõ đúng tên database đang kết nối):
//   node --env-file=.env deep_backfill_subjects.js --apply --confirm <tên database>
// Script chỉ in số lượng, không in mã hay dữ liệu của payment.
const COMMAND = 'node --env-file=.env deep_backfill_subjects.js';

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
  console.log("Connecting...");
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
    const Request = db.collection('studentpaymentrequests');
    const Class = db.collection('classes');

    // Find all success payments missing subjectName
    const payments = await Payment.find({
        status: 'success',
        $or: [{ subjectName: { $exists: false } }, { subjectName: null }, { subjectName: "" }]
    }).toArray();

    console.log(`Found ${payments.length} payments missing subjectName.`);

    let toFix = 0;
    let fixed = 0;
    let noTrace = 0;
    let unresolved = 0;
    let classesWithoutSubject = 0;

    for (const p of payments) {
        if (!p.requestIds || p.requestIds.length === 0) {
            noTrace++;
            continue;
        }

        // 1. Get Requests
        const requests = await Request.find({ _id: { $in: p.requestIds } }).toArray();
        let subjects = [];

        for (const req of requests) {
            // Try snapshot first
            if (req.classSubject) {
                subjects.push(req.classSubject);
            } else if (req.classId) {
                // Fallback to Class lookup
                const cls = await Class.findOne({ _id: req.classId });
                if (cls && cls.subject) {
                    subjects.push(cls.subject);
                } else {
                    classesWithoutSubject++;
                }
            }
        }

        // Unique subjects
        const uniqueSubjects = [...new Set(subjects.filter(s => s))].join(', ');

        if (uniqueSubjects) {
            toFix++;
            if (args.apply) {
                await Payment.updateOne(
                    { _id: p._id },
                    { $set: { subjectName: uniqueSubjects } }
                );
                fixed++;
            }
        } else {
            unresolved++;
        }
    }

    console.log(
      `Sẽ bổ sung tên môn: ${toFix} | không có yêu cầu thanh toán để lần: ${noTrace} | không xác định được môn: ${unresolved} | lượt tra lớp không có môn: ${classesWithoutSubject}`,
    );
    if (args.apply) {
      console.log(`Deep Backfill Finished. Fixed ${fixed}/${payments.length} payments.`);
    } else {
      console.log(`CHẠY THỬ, chưa ghi gì. Ghi thật: ${COMMAND} --apply --confirm ${dbName}`);
    }
  } finally {
    await mongoose.disconnect();
  }
}

if (require.main === module) {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error(`Thiếu MONGODB_URI. Chạy: ${COMMAND}`);
    process.exit(1);
  }
  run(uri, parseArgs(process.argv.slice(2))).catch((err) => {
    console.error(describeError(err, uri));
    process.exitCode = 1;
  });
}

module.exports = { parseArgs, hideUri, describeError };
