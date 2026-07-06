// Parses a YouTube URL in any common format and returns just the video ID.
// Supports: youtu.be/ID, youtube.com/watch?v=ID, youtube.com/shorts/ID, youtube.com/embed/ID
export function getYouTubeId(url) {
  if (!url) return null
  const patterns = [
    /youtu\.be\/([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/watch\?v=([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/shorts\/([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/embed\/([a-zA-Z0-9_-]{11})/,
  ]
  for (const p of patterns) {
    const m = url.match(p)
    if (m) return m[1]
  }
  return null
}

// YouTube serves default thumbnails at a predictable URL — no API key needed.
export function getThumbnailUrl(videoId) {
  return `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`
}

// youtube-nocookie.com = the privacy-enhanced embed domain (fewer trackers,
// same functionality). autoplay + loop (loop needs playlist=selfId to work
// on a single video) + minimal branding.
export function getEmbedUrl(videoId) {
  const params = new URLSearchParams({
    autoplay: '1',
    mute: '0',
    loop: '1',
    playlist: videoId,
    modestbranding: '1',
    rel: '0',
    playsinline: '1',
  })
  return `https://www.youtube-nocookie.com/embed/${videoId}?${params.toString()}`
}
