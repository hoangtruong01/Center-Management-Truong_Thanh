import api from '../api';

export interface Document {
    _id: string;
    title: string;
    description?: string;
    fileUrl: string;
    originalFileName?: string;
    ownerTeacherId: {
        _id: string;
        name: string;
        email: string;
    };
    classIds: Array<{
        _id: string;
        name: string;
        subject?: string;
    }>;
    visibility: 'class' | 'community';
    downloadCount: number;
    createdAt: string;
    updatedAt: string;
}

export interface UploadDocumentDto {
    file: any; // expo-document-picker result
    title: string;
    description?: string;
    classIds?: string[];
    visibility: 'class' | 'community';
}

export interface DocumentsApiModule {
    getMyDocuments: () => Promise<Document[]>;
    getForStudent: () => Promise<Document[]>;
    incrementDownload: (id: string) => Promise<void>;
    uploadDocument: (data: UploadDocumentDto) => Promise<Document>;
    deleteDocument: (id: string) => Promise<void>;
    axiosInstance: any;
}

const documentsApi: DocumentsApiModule = {
    // Lấy tài liệu của giáo viên
    getMyDocuments: async (): Promise<Document[]> => {
        const response = await api.get('/documents/my');
        return response.data;
    },

    // Lấy tài liệu cho học sinh
    getForStudent: async (): Promise<Document[]> => {
        const response = await api.get('/documents/for-student');
        return response.data;
    },

    // Tăng download count
    incrementDownload: async (id: string): Promise<void> => {
        await api.patch(`/documents/${id}/download`);
    },

    // Upload tài liệu mới (teacher only)
    uploadDocument: async (data: UploadDocumentDto): Promise<Document> => {
        const formData = new FormData();

        // Append file
        formData.append('file', {
            uri: data.file.uri,
            type: data.file.mimeType || 'application/octet-stream',
            name: data.file.name || 'document',
        } as any);

        // Append other fields
        formData.append('title', data.title);
        if (data.description) formData.append('description', data.description);
        formData.append('visibility', data.visibility);
        if (data.classIds && data.classIds.length > 0) {
            data.classIds.forEach((id) => formData.append('classIds', id));
        }

        // File upload goes to /documents/upload (POST /documents is only for http(s) links)
        const response = await api.post('/documents/upload', formData, {
            headers: {
                'Content-Type': 'multipart/form-data',
            },
            timeout: 180000,
        });
        return response.data;
    },

    // Xóa tài liệu
    deleteDocument: async (id: string): Promise<void> => {
        await api.delete(`/documents/${id}`);
    },

    axiosInstance: api,
};

export default documentsApi;

// ---------- Opening a document ----------

const UPLOADED_PREFIX = '/uploads/documents/';
const OBJECT_ID = /^[a-f0-9]{24}$/i;

export type DocumentTarget =
    /** Uploaded file: GET this API path with the Bearer header (BE 26604de). */
    | { kind: 'private'; path: string; key: string; nameHint: string }
    /** External http(s) link: open in the browser. */
    | { kind: 'link'; url: string }
    | null;

export function documentTarget(doc: Pick<Document, '_id' | 'fileUrl' | 'originalFileName' | 'title'>): DocumentTarget {
    const url = (doc.fileUrl || '').trim();
    if (/^https?:\/\//i.test(url)) return { kind: 'link', url };
    if (url.startsWith(UPLOADED_PREFIX) && OBJECT_ID.test(String(doc._id))) {
        return {
            kind: 'private',
            path: `/documents/${doc._id}/file`,
            key: String(doc._id),
            nameHint: doc.originalFileName || doc.title || 'tai-lieu',
        };
    }
    return null;
}

// ---------- Errors of upload / create ----------

/** Vietnamese message for a refused upload, chosen from the code/status; null = use friendlyError. */
export function documentErrorMessage(error: any): string | null {
    const status = error?.response?.status;
    const code = error?.response?.data?.code;
    if (code === 'DOCUMENT_INVALID_CLASS_IDS') return 'Danh sách lớp không hợp lệ. Vui lòng chọn lại lớp.';
    if (code === 'DOCUMENT_URL_REQUIRED') return 'Vui lòng chọn file hoặc nhập link tài liệu.';
    // BE SEC-05: file checked on upload
    if (code === 'DOCUMENT_FILE_REQUIRED') return 'Vui lòng chọn file.';
    if (code === 'DOCUMENT_FILE_TYPE_UNSUPPORTED') return 'Loại file không được hỗ trợ.';
    if (code === 'DOCUMENT_FILE_CONTENT_MISMATCH')
        return 'Nội dung file không khớp với loại file (file có thể bị hỏng hoặc bị đổi đuôi).';
    if (status === 404) return 'Có lớp bạn không dạy trong danh sách đã chọn. Vui lòng chọn lại lớp.';
    if (status === 403) return 'Bạn không có quyền đăng tài liệu cho chi nhánh này.';
    if (status === 413) return 'File quá lớn. Tối đa 50 MB.';
    return null;
}

