import { logError } from "@/lib/log";
export const uploadToCloudinary = async (file: File) => {
    const CLOUD_NAME = "dtwbakrv7"; // Tên Cloud Name
    const UPLOAD_PRESET = "sdn_upload"; // Tên Upload Preset

    const formData = new FormData();
    formData.append("file", file);
    formData.append("upload_preset", UPLOAD_PRESET);

    try {
        const response = await fetch(
            `https://api.cloudinary.com/v1_1/${CLOUD_NAME}/image/upload`,
            {
                method: "POST",
                body: formData,
            }
        );

        if (!response.ok) {
            throw new Error("Upload failed");
        }

        const data = await response.json();
        return data.secure_url;
    } catch (error) {
        logError("Error uploading to Cloudinary:", error);
        throw error;
    }
};
