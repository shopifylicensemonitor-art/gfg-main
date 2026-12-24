/**
 * lib/tracking.js — the links and the hidden picture that count clicks and opens.
 */
const { publicAddress } = require('./publicAddress');

/**
 * Parses the HTML email body, wraps outbound links in redirect tracking URLs,
 * and appends a hidden 1x1 image tracking pixel. Leaves the body as it is
 * when readers couldn't reach this server.
 */
function injectTracking(bodyHtml, queueItemId) {
  const baseUrl = publicAddress();
  if (!bodyHtml || !baseUrl) return bodyHtml;

  // Match href="url" or href='url'
  let trackedBody = bodyHtml.replace(/href=(["'])([^"'\s>]+)\1/gi, (match, quote, url) => {
    // Skip anchor tags, email links, phone links, and existing track routes
    if (url.startsWith('#') || url.startsWith('mailto:') || url.startsWith('tel:') || url.includes('/api/track/')) {
      return match;
    }
    const wrappedUrl = `${baseUrl}/api/track/click/${queueItemId}?url=${encodeURIComponent(url.replace(/&amp;/gi, '&'))}`;
    return `href=${quote}${wrappedUrl}${quote}`;
  });

  // Inject open tracking pixel
  const pixelUrl = `${baseUrl}/api/track/open/${queueItemId}`;
  const pixelTag = `<img src="${pixelUrl}" width="1" height="1" alt="" style="display:none;" />`;

  if (trackedBody.includes('</body>')) {
    trackedBody = trackedBody.replace('</body>', `${pixelTag}</body>`);
  } else {
    trackedBody += pixelTag;
  }

  return trackedBody;
}

/** An email that went out, as the reader saw it, without what counts opens and clicks: looking at it here is neither. */
function withoutTracking(html) {
  return String(html || '')
    .replace(/<img\b[^>]*\/api\/track\/open\/[^>]*>/gi, '')
    .replace(/href=(["'])[^"']*\/api\/track\/click\/[^"'?]*\?url=([^"'&]*)[^"']*\1/gi, (whole, quote, url) => {
      try {
        return `href=${quote}${decodeURIComponent(url).replace(/&/g, '&amp;')}${quote}`;
      } catch (_) {
        return whole;
      }
    });
}

module.exports = { injectTracking, withoutTracking };
