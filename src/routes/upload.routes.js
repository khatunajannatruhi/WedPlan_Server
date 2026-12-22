const express = require('express');
const { optionalAuth } = require('../middleware/auth');

const router = express.Router();

/**
 * Server-side ImgBB upload proxy. Keeps IMGBB_API_KEY private on the server.
 * Accepts `{ image: "<base64 string or data URL>", name?: "filename" }`.
 */
router.post('/upload', optionalAuth, async (req, res, next) => {
  try {
    const apiKey = process.env.IMGBB_API_KEY;
    if (!apiKey || apiKey.includes('replace_with_your') || apiKey.includes('your_imgbb')) {
      return res.status(503).json({
        message: 'Image hosting service (ImgBB) is not configured on the server. Add IMGBB_API_KEY to .env.',
        code: 'IMGBB_NOT_CONFIGURED',
      });
    }

    const rawImage = req.body?.image;
    if (!rawImage || typeof rawImage !== 'string') {
      return res.status(400).json({ message: 'Image data is required.' });
    }

    // Strip data URL prefix if provided
    const base64Data = rawImage.includes('base64,') ? rawImage.split('base64,')[1] : rawImage;

    // Limit roughly to 8MB decoded (~11M base64 chars)
    if (base64Data.length > 11_500_000) {
      return res.status(400).json({ message: 'Image is too large. Please upload an image under 8 MB.' });
    }

    const formData = new URLSearchParams();
    formData.append('image', base64Data);
    if (req.body?.name) {
      formData.append('name', String(req.body.name).slice(0, 80));
    }

    const response = await fetch(`https://api.imgbb.com/1/upload?key=${encodeURIComponent(apiKey)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formData.toString(),
    });

    const result = await response.json();
    if (!response.ok || !result?.success || !result?.data?.url) {
      return res.status(502).json({
        message: result?.error?.message || 'Failed to upload image to ImgBB.',
        code: 'UPLOAD_FAILED',
      });
    }

    return res.status(201).json({
      url: result.data.display_url || result.data.url,
      deleteUrl: result.data.delete_url || null,
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
