'use client';

import { useEffect, useState } from 'react';
import { logError } from '@/lib/log';
import { notify } from '@/lib/notify';
import {
    assignmentErrorMessage,
    teacherAssignmentService,
    type CreateAssignmentDto,
} from '@/lib/services/teacher-assignment.service';

export default function CreateAssignmentModal({
    onClose,
    onSuccess,
}: {
    onClose: () => void;
    onSuccess: () => void;
}) {
    const [formData, setFormData] = useState<Partial<CreateAssignmentDto>>({
        type: 'assignment',
    });
    // Giữ dạng chuỗi để ô trống vẫn là trống, không thành 0.
    const [maxScore, setMaxScore] = useState('10');
    const [classes, setClasses] = useState<{ _id: string; name?: string }[]>([]);
    const [loading, setLoading] = useState(false);

    useEffect(() => {
        teacherAssignmentService
            .getMyClasses()
            .then(setClasses)
            .catch((error: unknown) => {
                logError('Failed to load classes:', error);
                notify.error('Không tải được danh sách lớp, vui lòng thử lại');
            });
    }, []);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();

        if (!formData.title || !formData.classId || !formData.dueDate) {
            notify.warning('Vui lòng điền đầy đủ thông tin');
            return;
        }

        const max = Number(maxScore);
        if (!maxScore.trim() || !Number.isFinite(max) || max <= 0) {
            notify.warning('Điểm tối đa phải lớn hơn 0');
            return;
        }

        // Ô datetime-local không có múi giờ: đổi sang ISO theo giờ máy trước khi gửi.
        const due = new Date(formData.dueDate);
        if (Number.isNaN(due.getTime()) || due.getTime() <= Date.now()) {
            notify.warning('Hạn nộp phải sau thời điểm hiện tại');
            return;
        }

        try {
            setLoading(true);
            await teacherAssignmentService.createAssignment({
                ...(formData as CreateAssignmentDto),
                maxScore: max,
                dueDate: due.toISOString(),
            });
            onSuccess();
        } catch (error) {
            logError('Failed to create assignment:', error);
            notify.warning(assignmentErrorMessage(error, 'Không thể tạo bài tập. Vui lòng thử lại.'));
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
            <div className="bg-white rounded-lg p-8 max-w-2xl w-full max-h-[90vh] overflow-y-auto">
                <h2 className="text-2xl font-bold mb-6">Tạo Bài Tập Mới</h2>

                <form onSubmit={handleSubmit} className="space-y-4">
                    <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1">
                            Tên Bài <span className="text-red-500">*</span>
                        </label>
                        <input
                            type="text"
                            value={formData.title || ''}
                            onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                            className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                            placeholder="Bài tập tuần 3"
                            required
                        />
                    </div>

                    <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1">
                            Mô Tả
                        </label>
                        <textarea
                            value={formData.description || ''}
                            onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                            className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                            rows={3}
                            placeholder="Giải các bài tập từ 1-10..."
                        />
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                        <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1">
                                Lớp <span className="text-red-500">*</span>
                            </label>
                            <select
                              aria-label="Lớp"
                                value={formData.classId || ''}
                                onChange={(e) => setFormData({ ...formData, classId: e.target.value })}
                                className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                                required
                            >
                                <option value="">Chọn lớp</option>
                                {classes.map((cls) => (
                                    <option key={cls._id} value={cls._id}>
                                        {cls.name}
                                    </option>
                                ))}
                            </select>
                        </div>

                        <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1">
                                Loại <span className="text-red-500">*</span>
                            </label>
                            <select
                              aria-label="Loại"
                                value={formData.type || 'assignment'}
                                onChange={(e) => setFormData({ ...formData, type: e.target.value as 'assignment' | 'test' })}
                                className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                            >
                                <option value="assignment">Bài tập</option>
                                <option value="test">Kiểm tra</option>
                            </select>
                        </div>
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                        <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1">
                                Hạn Nộp <span className="text-red-500">*</span>
                            </label>
                            <input
                                type="datetime-local"
                                value={formData.dueDate || ''}
                                onChange={(e) => setFormData({ ...formData, dueDate: e.target.value })}
                                className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                                required
                            />
                        </div>

                        <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1">
                                Điểm Tối Đa <span className="text-red-500">*</span>
                            </label>
                            <input
                                type="number"
                                min="0.01"
                                step="any"
                                value={maxScore}
                                onChange={(e) => setMaxScore(e.target.value)}
                                className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                                required
                            />
                        </div>
                    </div>

                    <div className="flex justify-end space-x-3 mt-6">
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-4 py-2 border border-gray-300 rounded-md text-gray-700 hover:bg-gray-50"
                        >
                            Hủy
                        </button>
                        <button
                            type="submit"
                            disabled={loading}
                            className="px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-50"
                        >
                            {loading ? 'Đang tạo...' : 'Tạo Bài'}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}
