import { supabase } from './supabase';

// Product photos live in the public Supabase Storage bucket "product-images"
// (created by supabase/migrations/product_images.sql).
export const PRODUCT_IMAGE_BUCKET = 'product-images';

const MAX_INPUT_BYTES = 10 * 1024 * 1024; // before resizing
const MAX_DIMENSION = 1000; // longest side, in pixels
const JPEG_QUALITY = 0.85;

const SETUP_HINT = 'Product image storage is not set up yet. Run supabase/migrations/product_images.sql in the Supabase SQL Editor first.';

function loadImage(file) {
    return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
        img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That file could not be read as an image.')); };
        img.src = url;
    });
}

// Shrinks the photo so the menu loads quickly, and converts it to JPEG.
export async function resizeImage(file) {
    const img = await loadImage(file);
    const scale = Math.min(1, MAX_DIMENSION / Math.max(img.naturalWidth, img.naturalHeight));
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff'; // transparent PNGs get a white background instead of black
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY));
    if (!blob) throw new Error('Could not process the image. Please try a different file.');
    return blob;
}

// Uploads a product photo and returns its public URL.
export async function uploadProductImage(file, code) {
    if (!file || !file.type?.startsWith('image/')) {
        throw new Error('Please choose an image file (JPG, PNG or WEBP).');
    }
    if (file.size > MAX_INPUT_BYTES) {
        throw new Error('That image is larger than 10 MB. Please choose a smaller one.');
    }

    const blob = await resizeImage(file);
    const safeCode = String(code || 'product').trim().replace(/[^a-zA-Z0-9_-]/g, '') || 'product';
    const path = `${safeCode}-${Date.now()}.jpg`;

    const { error } = await supabase.storage
        .from(PRODUCT_IMAGE_BUCKET)
        .upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000', upsert: false });

    if (error) {
        const msg = error.message || '';
        if (/bucket not found|not found/i.test(msg)) throw new Error(SETUP_HINT);
        if (/row-level security|policy|unauthorized|403/i.test(msg)) throw new Error(SETUP_HINT);
        throw new Error(`Image upload failed: ${msg || 'unknown error'}`);
    }

    return supabase.storage.from(PRODUCT_IMAGE_BUCKET).getPublicUrl(path).data.publicUrl;
}

// Removes an old product photo (best effort; never throws).
// Only touches files inside our bucket, never bundled or external images.
export async function deleteProductImage(url) {
    try {
        const marker = `/storage/v1/object/public/${PRODUCT_IMAGE_BUCKET}/`;
        const idx = String(url || '').indexOf(marker);
        if (idx === -1) return;
        const path = decodeURIComponent(url.slice(idx + marker.length).split('?')[0]);
        if (path) await supabase.storage.from(PRODUCT_IMAGE_BUCKET).remove([path]);
    } catch (err) {
        console.warn('Could not delete old product image:', err);
    }
}
