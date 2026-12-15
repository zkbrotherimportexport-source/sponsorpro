"use client";

export interface CloudinaryUploadResult {
  publicId: string;
  secureUrl: string;
  format: string;
  bytes: number;
  resourceType: string;
  originalFilename: string;
}

const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

const ALLOWED_TYPES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
]);

export function validateDocumentFile(file: File): string | null {
  if (file.size > MAX_FILE_SIZE_BYTES) {
    return "File exceeds 10 MB limit. Please upload a compressed PDF or image.";
  }
  const ext = file.name.split(".").pop()?.toLowerCase() || "";
  const allowedExts = ["pdf", "jpg", "jpeg", "png", "webp", "doc", "docx"];
  if (!ALLOWED_TYPES.has(file.type) && !allowedExts.includes(ext)) {
    return "Unsupported file format. Upload PDF, JPG, PNG, WEBP, DOC, or DOCX.";
  }
  return null;
}

export async function uploadToCloudinary(params: {
  file: File;
  cloudName: string;
  uploadPreset: string;
  folder?: string;
  authToken?: string;
  onProgress?: (percent: number) => void;
}): Promise<CloudinaryUploadResult> {
  const cloudName = params.cloudName.trim();
  const uploadPreset = params.uploadPreset.trim();
  const folder = params.folder?.trim() || "zkbrothers/sponsorpro-documents";

  if (!cloudName) {
    throw new Error(
      "Document storage account is not configured. Go to Settings → System Config to add your Storage Account Name and Upload Preset."
    );
  }

  const formData = new FormData();
  formData.append("file", params.file);
  formData.append("folder", folder);

  // Try signed upload first if server has signing secret configured
  let useSigned = false;
  if (params.authToken && !uploadPreset) {
    const signRes = await fetch("/api/cloudinary/sign", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${params.authToken}`,
      },
      body: JSON.stringify({ folder }),
    });
    if (signRes.ok) {
      const signData = await signRes.json();
      if (signData.signature && signData.apiKey && signData.timestamp) {
        formData.append("signature", signData.signature);
        formData.append("api_key", signData.apiKey);
        formData.append("timestamp", String(signData.timestamp));
        useSigned = true;
      }
    }
  }

  if (!useSigned) {
    if (!uploadPreset) {
      throw new Error(
        "Document storage upload preset is missing. Configure it in Settings → System Config."
      );
    }
    formData.append("upload_preset", uploadPreset);
  }

  return new Promise<CloudinaryUploadResult>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/auto/upload`);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && params.onProgress) {
        const pct = Math.round((event.loaded / event.total) * 100);
        params.onProgress(pct);
      }
    };

    xhr.onload = () => {
      try {
        const data = JSON.parse(xhr.responseText);
        if (xhr.status >= 200 && xhr.status < 300 && data.secure_url) {
          resolve({
            publicId: data.public_id,
            secureUrl: data.secure_url,
            format: data.format || params.file.name.split(".").pop() || "file",
            bytes: data.bytes || params.file.size,
            resourceType: data.resource_type || "auto",
            originalFilename: data.original_filename || params.file.name,
          });
        } else {
          reject(
            new Error(
              data?.error?.message ||
                `Document upload failed (HTTP ${xhr.status}). Verify your storage configuration.`
            )
          );
        }
      } catch {
        reject(new Error("Invalid response from document storage service."));
      }
    };

    xhr.onerror = () => {
      reject(new Error("Network error while uploading document."));
    };

    xhr.send(formData);
  });
}
