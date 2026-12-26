ChromaFill.mount();

const motion = matchMedia('(prefers-reduced-motion: reduce)');
const videos = document.querySelectorAll('.feature video');
const visible = new Set();
const manuallyPaused = new Set();

function updatePlayback(video) {
    if (!visible.has(video) || document.hidden || motion.matches) {
        video.pause();
    } else if (!manuallyPaused.has(video)) {
        video.play().catch(() => {}); // Keep the poster visible if autoplay is blocked.
    }
}

const observer = new IntersectionObserver(entries => {
    for (const { target, intersectionRatio } of entries) {
        if (intersectionRatio >= 0.5) visible.add(target);
        else visible.delete(target);
        updatePlayback(target);
    }
}, { threshold: 0.5 });

for (const video of videos) {
    video.addEventListener('pause', () => {
        if (visible.has(video) && !document.hidden && !motion.matches) manuallyPaused.add(video);
    });
    video.addEventListener('play', () => manuallyPaused.delete(video));
    observer.observe(video);
}

motion.addEventListener('change', () => videos.forEach(updatePlayback));
document.addEventListener('visibilitychange', () => videos.forEach(updatePlayback));
