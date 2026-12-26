ChromaFill.mount();

const demo = document.querySelector('#products video');
const observer = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) demo.pause();
});
observer.observe(demo);

const nav = document.querySelector('nav');
const sections = [...document.querySelectorAll('.content section')];
const links = nav.querySelectorAll('a');
let current;
function updateNav() {
    nav.classList.toggle('scrolled', window.scrollY > 24);
    const atEnd = window.scrollY + innerHeight >= document.documentElement.scrollHeight - 2;
    const active = atEnd ? sections.at(-1) :
        sections.findLast(section => section.getBoundingClientRect().top <= innerHeight * .32);
    if (current === active) return;
    current = active;
    for (const link of links) {
        if (link.hash === '#' + active?.id) link.setAttribute('aria-current', 'location');
        else link.removeAttribute('aria-current');
    }
}
window.addEventListener('scroll', updateNav, { passive: true });
window.addEventListener('resize', updateNav);
new ResizeObserver(updateNav).observe(document.body);
updateNav();

const copy = document.getElementById('copy');
const address = document.querySelector('.email');
if (navigator.clipboard?.writeText) copy.hidden = false;
copy.addEventListener('click', async () => {
    const status = document.getElementById('status');
    try {
        await navigator.clipboard.writeText(address.pathname);
        status.textContent = 'Email address copied.';
    } catch {
        status.textContent = 'Select and copy the email address above.';
    }
});
