'use client';

import { SubmissionWork } from '@/components/assignments/submission-work';
import type { Assignment, Submission } from '@/lib/services/teacher-assignment.service';

export default function SubmissionsModal({
    assignment,
    submissions,
    onClose,
    onGrade,
}: {
    assignment: Assignment;
    submissions: Submission[];
    onClose: () => void;
    onGrade: (submission: Submission) => void;
}) {
    return (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
            <div className="bg-white rounded-lg p-8 max-w-4xl w-full max-h-[90vh] overflow-y-auto">
                <div className="flex justify-between items-start mb-6">
                    <div>
                        <h2 className="text-2xl font-bold">{assignment.title}</h2>
                        <p className="text-gray-600 mt-1">
                            {[assignment.classId?.name, assignment.subjectId?.name].filter(Boolean).join(' - ')}
                        </p>
                    </div>
                    <button onClick={onClose} aria-label="Đóng" className="text-gray-500 hover:text-gray-600">
                        <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                        </svg>
                    </button>
                </div>

                {submissions.length === 0 ? (
                    <div className="text-center py-12">
                        <p className="text-gray-500">Chưa có học sinh nào nộp bài</p>
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="min-w-full divide-y divide-gray-200">
                            <thead className="bg-gray-50">
                                <tr>
                                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">
                                        Học Sinh
                                    </th>
                                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">
                                        Nộp Lúc
                                    </th>
                                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">
                                        Trạng Thái
                                    </th>
                                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">
                                        Điểm
                                    </th>
                                    <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase">
                                        Hành Động
                                    </th>
                                </tr>
                            </thead>
                            <tbody className="bg-white divide-y divide-gray-200">
                                {submissions.map((submission) => (
                                    <tr key={submission._id} className="hover:bg-gray-50">
                                        <td className="px-6 py-4 align-top">
                                            <div className="text-sm font-medium text-gray-900">
                                                {submission.studentId?.name ?? 'Học sinh đã xoá'}
                                            </div>
                                            <div className="text-sm text-gray-500">{submission.studentId?.email}</div>
                                            <div className="mt-2 min-w-60">
                                                <SubmissionWork submission={submission} compact />
                                            </div>
                                        </td>
                                        <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                                            {new Date(submission.submittedAt).toLocaleString('vi-VN')}
                                        </td>
                                        <td className="px-6 py-4 whitespace-nowrap">
                                            <span
                                                className={`px-2 inline-flex text-xs leading-5 font-semibold rounded-full ${submission.status === 'submitted'
                                                        ? 'bg-green-100 text-green-800'
                                                        : 'bg-yellow-100 text-yellow-800'
                                                    }`}
                                            >
                                                {submission.status === 'submitted' ? 'Đúng hạn' : 'Trễ'}
                                            </span>
                                        </td>
                                        <td className="px-6 py-4 whitespace-nowrap text-sm">
                                            {submission.graded ? (
                                                <span className="text-green-600 font-medium">
                                                    {(submission.score ?? submission.grade)?.toLocaleString("vi-VN")}/{submission.maxScore?.toLocaleString("vi-VN")}
                                                </span>
                                            ) : (
                                                <span className="text-gray-500">Chưa chấm</span>
                                            )}
                                        </td>
                                        <td className="px-6 py-4 whitespace-nowrap text-right text-sm font-medium">
                                            <button
                                                onClick={() => onGrade(submission)}
                                                className={
                                                    submission.graded
                                                        ? 'text-gray-600 hover:text-gray-900'
                                                        : 'text-green-600 hover:text-green-900'
                                                }
                                            >
                                                {submission.graded ? 'Chấm lại' : 'Chấm Điểm'}
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>
        </div>
    );
}
