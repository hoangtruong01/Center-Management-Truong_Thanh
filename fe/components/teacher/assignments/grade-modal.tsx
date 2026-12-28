'use client';

import { useState } from 'react';
import { notify } from '@/lib/notify';
import type { Submission } from '@/lib/services/teacher-assignment.service';

export default function GradeModal({
    submission,
    maxScore,
    onClose,
    onSubmit,
}: {
    submission: Submission;
    maxScore: number;
    onClose: () => void;
    onSubmit: (score: number, feedback?: string) => void;
}) {
    // Chấm lại: điền sẵn điểm và nhận xét cũ.
    const isRegrade = submission.graded;
    const previousScore = submission.score ?? submission.grade;
    // Bài chưa chấm để trống: điền sẵn điểm tối đa thì bấm nhầm là HS được điểm tuyệt đối.
    const [score, setScore] = useState(
        isRegrade && typeof previousScore === 'number' ? String(previousScore) : '',
    );
    const [feedback, setFeedback] = useState(submission.feedback ?? '');
    const [loading, setLoading] = useState(false);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();

        const value = Number(score);
        if (!score.trim() || !Number.isFinite(value) || value < 0) {
            notify.warning('Vui lòng nhập điểm');
            return;
        }
        if (value > maxScore) {
            notify.warning(`Điểm không được vượt quá ${maxScore}`);
            return;
        }

        setLoading(true);
        await onSubmit(value, feedback);
        setLoading(false);
    };

    return (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
            <div className="bg-white rounded-lg p-8 max-w-md w-full">
                <h2 className="text-2xl font-bold mb-4">{isRegrade ? 'Chấm lại' : 'Chấm Bài'}</h2>
                <p className="text-gray-600 mb-6">
                    Học sinh: <span className="font-medium">{submission.studentId?.name ?? 'Học sinh đã xoá'}</span>
                    {isRegrade && typeof previousScore === 'number' && (
                        <span className="block text-sm">
                            Điểm hiện tại: {previousScore.toLocaleString("vi-VN")}/{(submission.maxScore ?? maxScore).toLocaleString("vi-VN")}. Lưu sẽ thay điểm cũ.
                        </span>
                    )}
                </p>

                <form onSubmit={handleSubmit} className="space-y-4">
                    <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1">
                            Điểm (Tối đa: {maxScore})
                        </label>
                        <input
                            type="number"
                            min="0"
                            max={maxScore}
                            step="0.01"
                            value={score}
                            onChange={(e) => setScore(e.target.value)}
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
                            placeholder="Bài làm tốt, cần cải thiện..."
                        />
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
                            className="px-4 py-2 bg-green-600 text-white rounded-md hover:bg-green-700 disabled:opacity-50"
                        >
                            {loading ? 'Đang chấm...' : '✓ Xác Nhận'}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}
