'use client';

/**
 * Bài tập đã giao: giao bài, xem bài HS nộp (web, mobile) và chấm điểm.
 * Chuyển từ /admin/teacher-assignments (giáo viên không vào được vì nằm sau quyền admin)
 * sang tab "Chấm Bài" của giáo viên.
 */
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { logError } from '@/lib/log';
import { notify } from '@/lib/notify';
import {
    teacherAssignmentService,
    type Assignment,
    type Submission,
} from '@/lib/services/teacher-assignment.service';
import CreateAssignmentModal from './create-assignment-modal';
import GradeModal from './grade-modal';
import SubmissionsModal from './submissions-modal';

export default function TeacherAssignments() {
    const [assignments, setAssignments] = useState<Assignment[]>([]);
    const [selectedAssignment, setSelectedAssignment] = useState<Assignment | null>(null);
    const [submissions, setSubmissions] = useState<Submission[]>([]);
    const [loading, setLoading] = useState(true);
    const [showCreateModal, setShowCreateModal] = useState(false);
    const [showSubmissionsModal, setShowSubmissionsModal] = useState(false);
    const [showGradeModal, setShowGradeModal] = useState(false);
    const [selectedSubmission, setSelectedSubmission] = useState<Submission | null>(null);

    const [reloadKey, setReloadKey] = useState(0);

    // Tải khi mở và sau khi giao bài mới (reloadKey tăng).
    useEffect(() => {
        let alive = true;
        teacherAssignmentService
            .getMyAssignments()
            .then((data) => alive && setAssignments(data))
            .catch((error: unknown) => {
                logError('Failed to load assignments:', error);
                if (alive) notify.error('Không tải được danh sách bài tập, vui lòng thử lại');
            })
            .finally(() => alive && setLoading(false));
        return () => {
            alive = false;
        };
    }, [reloadKey]);

    // Bài đang mở. Phản hồi của bài bấm trước đó thì bỏ, nếu không bài nộp của bài A
    // sẽ hiện dưới tên và điểm tối đa của bài B.
    const openIdRef = useRef<string | null>(null);

    const handleViewSubmissions = async (assignment: Assignment) => {
        openIdRef.current = assignment._id;
        try {
            const data = await teacherAssignmentService.getSubmissions(assignment._id);
            if (openIdRef.current !== assignment._id) return;
            setSelectedAssignment(assignment);
            setSubmissions(data);
            setShowSubmissionsModal(true);
        } catch (error) {
            logError('Failed to load submissions:', error);
            if (openIdRef.current === assignment._id) {
                notify.error('Không tải được bài nộp, vui lòng thử lại');
            }
        }
    };

    // Mở từ "Bài chờ chấm" ở Tổng quan (?bai=...): hiện luôn bài nộp của bài đó, một lần.
    const wantedId = useSearchParams().get('bai');
    const openedWanted = useRef(false);
    useEffect(() => {
        const wanted = assignments.find((a) => a._id === wantedId);
        if (!wanted || openedWanted.current) return;
        openedWanted.current = true;
        void handleViewSubmissions(wanted);
    }, [assignments, wantedId]);

    const handleGrade = (submission: Submission) => {
        setSelectedSubmission(submission);
        setShowGradeModal(true);
    };

    const handleSubmitGrade = async (score: number, feedback?: string) => {
        if (!selectedSubmission) return;

        try {
            await teacherAssignmentService.gradeSubmission({
                submissionId: selectedSubmission._id,
                score,
                feedback,
            });

            // Reload submissions
            if (selectedAssignment) {
                const data = await teacherAssignmentService.getSubmissions(selectedAssignment._id);
                if (openIdRef.current === selectedAssignment._id) setSubmissions(data);
            }

            setShowGradeModal(false);
            setSelectedSubmission(null);
            notify.success(`Đã lưu điểm của ${selectedSubmission.studentId?.name ?? 'học sinh'}`);
        } catch (error) {
            logError('Failed to grade submission:', error);
            const message = error instanceof Error ? error.message : '';
            notify.warning(
                message && !message.startsWith('Request failed')
                    ? `Không lưu được điểm: ${message}`
                    : 'Không thể chấm bài. Vui lòng thử lại.',
            );
        }
    };

    if (loading && assignments.length === 0) {
        return (
            <div className="flex items-center justify-center py-12">
                <div className="text-center">
                    <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto"></div>
                    <p className="mt-4 text-gray-600">Đang tải...</p>
                </div>
            </div>
        );
    }

    return (
        <div className="space-y-6">
            {/* Header */}
            <div className="flex justify-between items-center">
                <div>
                    <h2 className="text-2xl font-bold text-gray-900">Quản lý Bài Tập</h2>
                    <p className="text-gray-600 mt-1">Giao bài và chấm điểm cho học sinh</p>
                </div>
                <button
                    onClick={() => setShowCreateModal(true)}
                    className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-lg text-sm font-medium transition-colors"
                >
                    + Tạo Bài Mới
                </button>
            </div>

            {/* Assignments Table */}
            {assignments.length === 0 ? (
                <div className="text-center py-12 bg-white rounded-[20px]">
                    <svg
                        className="mx-auto h-12 w-12 text-gray-500"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                    >
                        <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
                        />
                    </svg>
                    <h3 className="mt-2 text-sm font-medium text-gray-900">Chưa có bài tập nào</h3>
                    <p className="mt-1 text-sm text-gray-500">Bắt đầu bằng cách tạo bài tập mới.</p>
                    <div className="mt-6">
                        <button
                            onClick={() => setShowCreateModal(true)}
                            className="bg-blue-600 hover:bg-blue-700 text-white px-6 py-2 rounded-lg text-sm font-medium"
                        >
                            + Tạo Bài Mới
                        </button>
                    </div>
                </div>
            ) : (
                <div className="overflow-x-auto rounded-[20px] bg-white">
                    <table className="min-w-full divide-y divide-gray-200">
                        <thead>
                            <tr>
                                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                                    Tên Bài
                                </th>
                                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                                    Lớp
                                </th>
                                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                                    Môn
                                </th>
                                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                                    Loại
                                </th>
                                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                                    Hạn Nộp
                                </th>
                                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                                    Điểm
                                </th>
                                <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">
                                    Hành Động
                                </th>
                            </tr>
                        </thead>
                        <tbody className="bg-white divide-y divide-gray-200">
                            {assignments.map((assignment) => (
                                <tr key={assignment._id} className="hover:bg-gray-50">
                                    <td className="px-6 py-4 whitespace-nowrap">
                                        <div className="text-sm font-medium text-gray-900">{assignment.title}</div>
                                        {assignment.description && (
                                            <div className="text-sm text-gray-500 truncate max-w-xs">
                                                {assignment.description}
                                            </div>
                                        )}
                                    </td>
                                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                                        {assignment.classId?.name ?? '-'}
                                    </td>
                                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                                        {assignment.subjectId?.name || '-'}
                                    </td>
                                    <td className="px-6 py-4 whitespace-nowrap">
                                        <span
                                            className={`px-2 inline-flex text-xs leading-5 font-semibold rounded-full ${assignment.type === 'test'
                                                    ? 'bg-red-100 text-red-800'
                                                    : 'bg-blue-100 text-blue-800'
                                                }`}
                                        >
                                            {assignment.type === 'test' ? 'Kiểm tra' : 'Bài tập'}
                                        </span>
                                    </td>
                                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                                        {new Date(assignment.dueDate).toLocaleDateString('vi-VN')}
                                    </td>
                                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                                        {assignment.maxScore}
                                    </td>
                                    <td className="px-6 py-4 whitespace-nowrap text-right text-sm font-medium">
                                        <button
                                            onClick={() => handleViewSubmissions(assignment)}
                                            className="text-blue-600 hover:text-blue-900"
                                        >
                                            Xem Bài Nộp
                                        </button>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}

            {/* Create Assignment Modal */}
            {showCreateModal && (
                <CreateAssignmentModal
                    onClose={() => setShowCreateModal(false)}
                    onSuccess={() => {
                        setShowCreateModal(false);
                        setReloadKey((k) => k + 1);
                    }}
                />
            )}

            {/* Submissions Modal */}
            {showSubmissionsModal && selectedAssignment && (
                <SubmissionsModal
                    assignment={selectedAssignment}
                    submissions={submissions}
                    onClose={() => {
                        openIdRef.current = null;
                        setShowSubmissionsModal(false);
                        setSelectedAssignment(null);
                    }}
                    onGrade={handleGrade}
                />
            )}

            {/* Grade Modal */}
            {showGradeModal && selectedSubmission && selectedAssignment && (
                <GradeModal
                    submission={selectedSubmission}
                    maxScore={selectedAssignment.maxScore}
                    onClose={() => {
                        setShowGradeModal(false);
                        setSelectedSubmission(null);
                    }}
                    onSubmit={handleSubmitGrade}
                />
            )}
        </div>
    );
}
