(function (global) {
    function mount(id) {
        const fill = document.getElementById(id || "chroma-fill");
        if (!fill) return;
        const update = () => {
            const max = document.documentElement.scrollHeight - window.innerHeight;
            const frac = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
            fill.style.setProperty("--fill", `${frac * 100}%`);
        };
        window.addEventListener("scroll", update, { passive: true });
        window.addEventListener("resize", update, { passive: true });
        update();
    }
    global.ChromaFill = { mount };
})(window);
