'use client';

import { useState, useEffect } from 'react';
import {
    teacherAssignmentService,
    Assignment,
    Submission,
    CreateAssignmentDto,
    assignmentErrorMessage,
} from '@/lib/services/teacher-assignment.service';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { parseScore, scoreError } from '@/lib/validation';
import { SubmissionWork } from '@/components/assignments/submission-work';
import { toLocalDateTimeInput } from '@/lib/date';

export default function TeacherAssignmentsTab() {
    const [assignments, setAssignments] = useState<Assignment[]>([]);
    const [selectedAssignment, setSelectedAssignment] = useState<Assignment | null>(null);
    const [submissions, setSubmissions] = useState<Submission[]>([]);
    const [loading, setLoading] = useState(true);
    const [showCreateModal, setShowCreateModal] = useState(false);
    const [showSubmissionsModal, setShowSubmissionsModal] = useState(false);
    const [showGradeModal, setShowGradeModal] = useState(false);
    const [selectedSubmission, setSelectedSubmission] = useState<Submission | null>(null);
    // Sửa/xoá: tải chi tiết trước để biết đã có bài nộp/điểm chưa (submissionCount, gradedCount).
    const [editingAssignment, setEditingAssignment] = useState<Assignment | null>(null);
    const [deletingAssignment, setDeletingAssignment] = useState<Assignment | null>(null);
    const [openingId, setOpeningId] = useState<string | null>(null);

    const openDetail = async (assignment: Assignment, then: (detail: Assignment) => void) => {
        try {
            setOpeningId(assignment._id);
            then(await teacherAssignmentService.getAssignment(assignment._id));
        } catch (error) {
            console.error('Failed to load assignment:', error);
            alert(assignmentErrorMessage(error, 'Không tải được bài, vui lòng thử lại'));
        } finally {
            setOpeningId(null);
        }
    };

    // Load assignments
    useEffect(() => {
        loadAssignments();
    }, []);

    const loadAssignments = async () => {
        try {
            setLoading(true);
            const data = await teacherAssignmentService.getMyAssignments();
            setAssignments(data);
        } catch (error) {
            console.error('Failed to load assignments:', error);
        } finally {
            setLoading(false);
        }
    };

    const handleViewSubmissions = async (assignment: Assignment) => {
        try {
            setSelectedAssignment(assignment);
            setLoading(true);
            const data = await teacherAssignmentService.getSubmissions(assignment._id);
            setSubmissions(data);
            setShowSubmissionsModal(true);
        } catch (error) {
            console.error('Failed to load submissions:', error);
        } finally {
            setLoading(false);
        }
    };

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
                setSubmissions(data);
            }

            setShowGradeModal(false);
            setSelectedSubmission(null);
        } catch (error) {
            console.error('Failed to grade submission:', error);
            const message = error instanceof Error ? error.message : '';
            alert(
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
                <Button
                    onClick={() => setShowCreateModal(true)}
                    className="bg-blue-600 hover:bg-blue-700"
                >
                    + Tạo Bài Mới
                </Button>
            </div>

            {/* Assignments Table */}
            {assignments.length === 0 ? (
                <Card className="p-12 text-center">
                    <svg
                        className="mx-auto h-12 w-12 text-gray-400"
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
                        <Button
                            onClick={() => setShowCreateModal(true)}
                            className="bg-blue-600 hover:bg-blue-700"
                        >
                            + Tạo Bài Mới
                        </Button>
                    </div>
                </Card>
            ) : (
                <Card>
                    <div className="overflow-x-auto">
                        <table className="min-w-full divide-y divide-gray-200">
                            <thead className="bg-gray-50">
                                <tr>
                                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">
                                        Tên Bài
                                    </th>
                                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">
                                        Lớp
                                    </th>
                                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">
                                        Môn
                                    </th>
                                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">
                                        Loại
                                    </th>
                                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">
                                        Hạn Nộp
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
                                {assignments.map((assignment) => (
                                    <tr key={assignment._id} className="hover:bg-gray-50">
                                        <td className="px-6 py-4">
                                            <div className="text-sm font-medium text-gray-900">{assignment.title}</div>
                                            {assignment.description && (
                                                <div className="text-sm text-gray-500 truncate max-w-xs">
                                                    {assignment.description}
                                                </div>
                                            )}
                                        </td>
                                        <td className="px-6 py-4 text-sm text-gray-900">
                                            {assignment.classId.name}
                                        </td>
                                        <td className="px-6 py-4 text-sm text-gray-900">
                                            {assignment.subjectId?.name || '-'}
                                        </td>
                                        <td className="px-6 py-4">
                                            <span
                                                className={`px-2 inline-flex text-xs leading-5 font-semibold rounded-full ${assignment.type === 'test'
                                                    ? 'bg-red-100 text-red-800'
                                                    : 'bg-blue-100 text-blue-800'
                                                    }`}
                                            >
                                                {assignment.type === 'test' ? 'Kiểm tra' : 'Bài tập'}
                                            </span>
                                        </td>
                                        <td className="px-6 py-4 text-sm text-gray-500">
                                            {new Date(assignment.dueDate).toLocaleDateString('vi-VN')}
                                        </td>
                                        <td className="px-6 py-4 text-sm text-gray-900">
                                            {assignment.maxScore}
                                        </td>
                                        <td className="px-6 py-4 text-right text-sm font-medium whitespace-nowrap">
                                            <button
                                                onClick={() => handleViewSubmissions(assignment)}
                                                className="text-blue-600 hover:text-blue-900"
                                            >
                                                Xem Bài Nộp
                                            </button>
                                            <button
                                                onClick={() => openDetail(assignment, setEditingAssignment)}
                                                disabled={openingId === assignment._id}
                                                className="ml-4 text-gray-700 hover:text-gray-900 disabled:opacity-50"
                                            >
                                                Sửa
                                            </button>
                                            <button
                                                onClick={() => openDetail(assignment, setDeletingAssignment)}
                                                disabled={openingId === assignment._id}
                                                className="ml-4 text-red-600 hover:text-red-800 disabled:opacity-50"
                                            >
                                                Xoá
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </Card>
            )}

            {/* Modals */}
            {showCreateModal && (
                <AssignmentFormModal
                    onClose={() => setShowCreateModal(false)}
                    onSuccess={() => {
                        setShowCreateModal(false);
                        loadAssignments();
                    }}
                />
            )}

            {editingAssignment && (
                <AssignmentFormModal
                    editing={editingAssignment}
                    onClose={() => setEditingAssignment(null)}
                    onSuccess={() => {
                        setEditingAssignment(null);
                        loadAssignments();
                    }}
                />
            )}

            {deletingAssignment && (
                <DeleteAssignmentDialog
                    assignment={deletingAssignment}
                    onClose={() => setDeletingAssignment(null)}
                    onDeleted={() => {
                        setDeletingAssignment(null);
                        loadAssignments();
                    }}
                />
            )}

            {showSubmissionsModal && selectedAssignment && (
                <SubmissionsModal
                    assignment={selectedAssignment}
                    submissions={submissions}
                    onClose={() => {
                        setShowSubmissionsModal(false);
                        setSelectedAssignment(null);
                    }}
                    onGrade={handleGrade}
                />
            )}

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

/**
 * Form giao bài / sửa bài.
 * Sửa (editing có submissionCount, gradedCount từ GET /assignments/:id):
 * - Đã có bài nộp: khoá ô Lớp (BE trả 409 ASSIGNMENT_HAS_SUBMISSIONS nếu vẫn đổi).
 * - Đã có điểm: khoá ô Điểm tối đa (BE trả 409 ASSIGNMENT_HAS_GRADES).
 * - Chỉ kiểm hạn nộp ở tương lai khi đổi hạn; chỉ gửi các trường đã đổi.
 */
function AssignmentFormModal({
    editing,
    onClose,
    onSuccess,
}: {
    editing?: Assignment;
    onClose: () => void;
    onSuccess: () => void;
}) {
    const isEdit = !!editing;
    const lockClass = (editing?.submissionCount ?? 0) > 0;
    const lockMaxScore = (editing?.gradedCount ?? 0) > 0;
    const initial = {
        title: editing?.title ?? '',
        description: editing?.description ?? '',
        classId: editing?.classId?._id ?? '',
        type: (editing?.type ?? 'assignment') as 'assignment' | 'test',
        dueDate: toLocalDateTimeInput(editing?.dueDate),
        maxScore: editing?.maxScore ?? 10,
    };
    const [loading, setLoading] = useState(false);
    const [classes, setClasses] = useState<{ _id: string; name: string }[]>([]);
    const [formData, setFormData] = useState(initial);

    useEffect(() => {
        loadClasses();
    }, []);

    const loadClasses = async () => {
        try {
            const data = await teacherAssignmentService.getMyClasses();
            setClasses(data);
        } catch (error) {
            console.error('Failed to load classes:', error);
        }
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();

        if (!formData.title || !formData.classId || !formData.dueDate) {
            alert('Vui lòng điền đầy đủ thông tin bắt buộc');
            return;
        }

        // Sửa bài: chỉ kiểm khi đổi hạn (bài đã quá hạn vẫn sửa được tên, mô tả...).
        const dueChanged = !isEdit || formData.dueDate !== initial.dueDate;
        if (dueChanged && new Date(formData.dueDate).getTime() <= Date.now()) {
            alert('Hạn nộp phải sau thời điểm hiện tại');
            return;
        }

        if (!Number.isFinite(formData.maxScore) || formData.maxScore <= 0) {
            alert('Điểm tối đa phải lớn hơn 0');
            return;
        }

        try {
            setLoading(true);

            // Convert datetime-local to ISO 8601
            const dueDateISO = new Date(formData.dueDate).toISOString();

            if (editing) {
                const changes: Partial<CreateAssignmentDto> = {};
                if (formData.title !== initial.title) changes.title = formData.title;
                if (formData.description !== initial.description) changes.description = formData.description;
                if (formData.classId !== initial.classId) changes.classId = formData.classId;
                if (formData.type !== initial.type) changes.type = formData.type;
                if (dueChanged) changes.dueDate = dueDateISO;
                if (formData.maxScore !== initial.maxScore) changes.maxScore = formData.maxScore;
                if (Object.keys(changes).length > 0) {
                    await teacherAssignmentService.updateAssignment(editing._id, changes);
                }
            } else {
                await teacherAssignmentService.createAssignment({
                    ...formData,
                    dueDate: dueDateISO,
                });
            }
            onSuccess();
        } catch (error: unknown) {
            console.error(isEdit ? 'Failed to update assignment:' : 'Failed to create assignment:', error);
            // ASSIGNMENT_DUE_IN_PAST / ASSIGNMENT_HAS_SUBMISSIONS / ASSIGNMENT_HAS_GRADES
            alert(
                assignmentErrorMessage(
                    error,
                    isEdit ? 'Không lưu được bài, vui lòng thử lại' : 'Không thể tạo bài, vui lòng thử lại',
                ),
            );
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
            <Card className="max-w-2xl w-full max-h-[90vh] overflow-y-auto">
                <div className="p-6">
                    <h3 className="text-xl font-bold text-gray-900 mb-4">
                        {isEdit ? 'Sửa Bài' : 'Tạo Bài Mới'}
                    </h3>
                    {isEdit && (
                        <p className="text-sm text-gray-500 mb-4">
                            Đã nộp: {editing?.submissionCount ?? 0} · Đã chấm: {editing?.gradedCount ?? 0}
                        </p>
                    )}

                    <form onSubmit={handleSubmit} className="space-y-4">
                        {/* Title */}
                        <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1">
                                Tên Bài <span className="text-red-500">*</span>
                            </label>
                            <input
                                type="text"
                                value={formData.title}
                                onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                                className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                                placeholder="VD: Bài tập tuần 1"
                                required
                            />
                        </div>

                        {/* Description */}
                        <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1">
                                Mô Tả
                            </label>
                            <textarea
                                value={formData.description}
                                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                                className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                                rows={3}
                                placeholder="Mô tả chi tiết về bài tập..."
                            />
                        </div>

                        {/* Class */}
                        <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1">
                                Lớp <span className="text-red-500">*</span>
                            </label>
                            <select
                                value={formData.classId}
                                onChange={(e) => setFormData({ ...formData, classId: e.target.value })}
                                disabled={lockClass}
                                className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-gray-100 disabled:text-gray-500"
                                required
                            >
                                <option value="">-- Chọn lớp --</option>
                                {/* Lớp hiện tại của bài luôn có trong danh sách khi sửa */}
                                {editing && !classes.some((c) => c._id === initial.classId) && (
                                    <option value={initial.classId}>{editing.classId?.name}</option>
                                )}
                                {classes.map((cls) => (
                                    <option key={cls._id} value={cls._id}>
                                        {cls.name}
                                    </option>
                                ))}
                            </select>
                            {lockClass && (
                                <p className="mt-1 text-xs text-amber-700">
                                    Bài đã có học sinh nộp nên không chuyển sang lớp khác được.
                                </p>
                            )}
                        </div>

                        {/* Type */}
                        <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1">
                                Loại <span className="text-red-500">*</span>
                            </label>
                            <select
                                value={formData.type}
                                onChange={(e) => setFormData({ ...formData, type: e.target.value as any })}
                                className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                                required
                            >
                                <option value="assignment">Bài tập</option>
                                <option value="test">Kiểm tra</option>
                            </select>
                        </div>

                        {/* Due Date */}
                        <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1">
                                Hạn Nộp <span className="text-red-500">*</span>
                            </label>
                            <input
                                type="datetime-local"
                                value={formData.dueDate}
                                onChange={(e) => setFormData({ ...formData, dueDate: e.target.value })}
                                className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                                required
                            />
                        </div>

                        {/* Max Score */}
                        <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1">
                                Điểm Tối Đa <span className="text-red-500">*</span>
                            </label>
                            <input
                                type="number"
                                min="0"
                                step="0.5"
                                value={formData.maxScore}
                                onChange={(e) => setFormData({ ...formData, maxScore: parseFloat(e.target.value) })}
                                disabled={lockMaxScore}
                                className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-gray-100 disabled:text-gray-500"
                                required
                            />
                            {lockMaxScore && (
                                <p className="mt-1 text-xs text-amber-700">
                                    Bài đã có điểm nên không đổi được điểm tối đa.
                                </p>
                            )}
                        </div>

                        {/* Buttons */}
                        <div className="flex gap-3 pt-4">
                            <Button
                                type="submit"
                                disabled={loading}
                                className="flex-1 bg-blue-600 hover:bg-blue-700 text-white"
                            >
                                {loading
                                    ? isEdit ? 'Đang lưu...' : 'Đang tạo...'
                                    : isEdit ? 'Lưu thay đổi' : 'Tạo Bài'}
                            </Button>
                            <Button
                                type="button"
                                onClick={onClose}
                                disabled={loading}
                                variant="outline"
                                className="flex-1"
                            >
                                Hủy
                            </Button>
                        </div>
                    </form>
                </div>
            </Card>
        </div>
    );
}

/**
 * Xác nhận xoá bài. Đã có bài nộp thì khoá nút xoá (BE cũng trả 409 ASSIGNMENT_HAS_SUBMISSIONS).
 */
function DeleteAssignmentDialog({
    assignment,
    onClose,
    onDeleted,
}: {
    assignment: Assignment;
    onClose: () => void;
    onDeleted: () => void;
}) {
    const [deleting, setDeleting] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const hasSubmissions = (assignment.submissionCount ?? 0) > 0;

    const handleDelete = async () => {
        try {
            setDeleting(true);
            setError(null);
            await teacherAssignmentService.deleteAssignment(assignment._id);
            onDeleted();
        } catch (err) {
            console.error('Failed to delete assignment:', err);
            setError(assignmentErrorMessage(err, 'Không xoá được bài, vui lòng thử lại'));
        } finally {
            setDeleting(false);
        }
    };

    return (
        <div
            className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-assignment-title"
            onKeyDown={(e) => e.key === 'Escape' && !deleting && onClose()}
        >
            <Card className="max-w-md w-full p-6 space-y-4">
                <h3 id="delete-assignment-title" className="text-lg font-bold text-gray-900">
                    Xoá bài &quot;{assignment.title}&quot;?
                </h3>
                {hasSubmissions ? (
                    <p className="text-sm text-amber-700">
                        Bài đã có học sinh nộp, không xoá được. Đã nộp: {assignment.submissionCount}.
                    </p>
                ) : (
                    <p className="text-sm text-gray-600">
                        Lớp {assignment.classId?.name}. Bài sẽ bị xoá và học sinh không còn thấy bài này. Không hoàn tác được.
                    </p>
                )}
                {error && <p className="text-sm text-red-600">{error}</p>}
                <div className="flex gap-3">
                    <Button
                        type="button"
                        variant="outline"
                        className="flex-1"
                        onClick={onClose}
                        disabled={deleting}
                    >
                        {hasSubmissions ? 'Đóng' : 'Huỷ'}
                    </Button>
                    <Button
                        type="button"
                        className="flex-1 bg-red-600 hover:bg-red-700 text-white"
                        onClick={handleDelete}
                        disabled={hasSubmissions || deleting}
                    >
                        {deleting ? 'Đang xoá...' : 'Xoá bài'}
                    </Button>
                </div>
            </Card>
        </div>
    );
}

// Submissions Modal Component
function SubmissionsModal({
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
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
            <Card className="max-w-4xl w-full max-h-[90vh] overflow-y-auto">
                <div className="p-6">
                    <div className="flex justify-between items-start mb-4">
                        <div>
                            <h3 className="text-xl font-bold text-gray-900">{assignment.title}</h3>
                            <p className="text-sm text-gray-600 mt-1">
                                Bài nộp: {submissions.length} học sinh
                            </p>
                        </div>
                        <button
                            onClick={onClose}
                            className="text-gray-400 hover:text-gray-600"
                        >
                            ✕
                        </button>
                    </div>

                    {submissions.length === 0 ? (
                        <div className="text-center py-12">
                            <p className="text-gray-500">Chưa có học sinh nào nộp bài</p>
                        </div>
                    ) : (
                        <div className="space-y-3">
                            {submissions.map((submission) => (
                                <div
                                    key={submission._id}
                                    className="border border-gray-200 rounded-lg p-4 hover:bg-gray-50"
                                >
                                    <div className="flex justify-between items-start gap-4">
                                        <div className="min-w-0 flex-1">
                                            <p className="font-medium text-gray-900">
                                                {submission.studentId.name}
                                            </p>
                                            <p className="text-sm text-gray-600">
                                                {submission.studentId.email}
                                            </p>
                                            <p className="text-xs text-gray-500 mt-1">
                                                Nộp: {new Date(submission.submittedAt).toLocaleString('vi-VN')}
                                            </p>
                                            {submission.status === 'late' && (
                                                <span className="inline-block mt-1 px-2 py-0.5 text-xs font-semibold rounded-full bg-red-100 text-red-800">
                                                    Trễ hạn
                                                </span>
                                            )}
                                            <div className="mt-2">
                                                <SubmissionWork submission={submission} />
                                            </div>
                                        </div>
                                        <div className="flex shrink-0 gap-2">
                                            {!submission.graded && (
                                                <button
                                                    onClick={() => onGrade(submission)}
                                                    className="px-3 py-1 text-sm bg-blue-600 text-white rounded hover:bg-blue-700"
                                                >
                                                    Chấm Điểm
                                                </button>
                                            )}
                                            {submission.graded && (
                                                <>
                                                    <div className="px-3 py-1 text-sm bg-green-100 text-green-800 rounded">
                                                        Điểm: {submission.score ?? submission.grade}/{submission.maxScore}
                                                    </div>
                                                    <button
                                                        onClick={() => onGrade(submission)}
                                                        className="px-3 py-1 text-sm border border-gray-300 rounded hover:bg-gray-100"
                                                    >
                                                        Chấm lại
                                                    </button>
                                                </>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}

                    <div className="mt-6">
                        <Button onClick={onClose} variant="outline" className="w-full">
                            Đóng
                        </Button>
                    </div>
                </div>
            </Card>
        </div>
    );
}

// Grade Modal Component
function GradeModal({
    submission,
    maxScore,
    onClose,
    onSubmit,
}: {
    submission: Submission;
    maxScore: number;
    onClose: () => void;
    onSubmit: (score: number, feedback?: string) => Promise<void>;
}) {
    // Chấm lại: điền sẵn điểm và nhận xét cũ.
    const isRegrade = submission.graded;
    const previousScore = submission.score ?? submission.grade;
    // Giữ chuỗi gõ vào để nhận cả dấu phẩy ("8,5").
    const [scoreText, setScoreText] = useState(
        isRegrade && typeof previousScore === 'number' ? String(previousScore).replace('.', ',') : '',
    );
    const [feedback, setFeedback] = useState(submission.feedback ?? '');
    const [loading, setLoading] = useState(false);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();

        const score = parseScore(scoreText);
        if (score === null) {
            alert('Vui lòng nhập điểm');
            return;
        }
        const err = scoreError(score, maxScore);
        if (err) {
            alert(`${err} (điểm từ 0 đến ${maxScore}, có thể dùng dấu phẩy, vd 8,5)`);
            return;
        }

        try {
            setLoading(true);
            await onSubmit(score, feedback);
        } catch (error) {
            console.error('Failed to grade:', error);
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
            <Card className="max-w-md w-full">
                <div className="p-6">
                    <h3 className="text-xl font-bold text-gray-900 mb-4">
                        {isRegrade ? 'Chấm lại' : 'Chấm Điểm'}
                    </h3>

                    <div className="mb-4 p-3 bg-gray-50 rounded">
                        <p className="text-sm font-medium text-gray-900">{submission.studentId.name}</p>
                        <p className="text-xs text-gray-600">{submission.studentId.email}</p>
                        {isRegrade && typeof previousScore === 'number' && (
                            <p className="mt-1 text-xs text-gray-600">
                                Điểm hiện tại: {previousScore}/{submission.maxScore ?? maxScore}. Lưu sẽ thay điểm cũ.
                            </p>
                        )}
                    </div>

                    <form onSubmit={handleSubmit} className="space-y-4">
                        <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1">
                                Điểm <span className="text-red-500">*</span>
                                <span className="text-gray-500 ml-2">(Tối đa: {maxScore})</span>
                            </label>
                            <input
                                type="text"
                                inputMode="decimal"
                                placeholder={`0 – ${maxScore}`}
                                value={scoreText}
                                onChange={(e) => setScoreText(e.target.value)}
                                className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                                required
                            />
                        </div>

                        <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1">
                                Nhận Xét
                            </label>
                            <textarea
                                value={feedback}
                                onChange={(e) => setFeedback(e.target.value)}
                                className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                                rows={4}
                                placeholder="Nhận xét về bài làm của học sinh..."
                            />
                        </div>

                        <div className="flex gap-3 pt-2">
                            <Button
                                type="submit"
                                disabled={loading}
                                className="flex-1 bg-blue-600 hover:bg-blue-700 text-white"
                            >
                                {loading ? 'Đang lưu...' : 'Lưu Điểm'}
                            </Button>
                            <Button
                                type="button"
                                onClick={onClose}
                                disabled={loading}
                                variant="outline"
                                className="flex-1"
                            >
                                Hủy
                            </Button>
                        </div>
                    </form>
                </div>
            </Card>
        </div>
    );
}
