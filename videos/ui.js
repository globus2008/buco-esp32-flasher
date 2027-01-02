/**
 * Video help - the videos of videos.json, newest first. Each has its own folder:
 * video.mp4, poster.jpg and <language>.vtt. The picture is the same for every language;
 * the captions lie over its lower edge and follow the language of the page.
 * The version in their addresses keeps a browser from playing an old video with new captions.
 * Written by scripts/video/compose.py, mounted by index.html like the other tools.
 */
const NAMES = { en: 'English', cs: 'Čeština', de: 'Deutsch', fr: 'Français', hr: 'Hrvatski', hu: 'Magyar', pl: 'Polski', sk: 'Slovenčina' };
const LANGS = Object.keys(NAMES);
const TEXTS = {
    title: ['Video help', 'Video nápověda', 'Video-Hilfe', 'Aide vidéo', 'Video pomoć', 'Videósúgó', 'Pomoc wideo', 'Video pomocník'],
    intro: ['Step by step videos without sound. The captions follow the language of this page.', 'Videa krok za krokem, bez zvuku. Titulky se řídí jazykem této stránky.', 'Videos Schritt für Schritt, ohne Ton. Die Untertitel folgen der Sprache dieser Seite.', 'Des vidéos pas à pas, sans son. Les sous-titres suivent la langue de cette page.', 'Videozapisi korak po korak, bez zvuka. Titlovi prate jezik ove stranice.', 'Lépésről lépésre haladó videók, hang nélkül. A feliratok az oldal nyelvét követik.', 'Filmy krok po kroku, bez dźwięku. Napisy są w języku tej strony.', 'Videá krok za krokom, bez zvuku. Titulky sa riadia jazykom tejto stránky.'],
    chapters: ['Chapters', 'Kapitoly', 'Kapitel', 'Chapitres', 'Poglavlja', 'Fejezetek', 'Rozdziały', 'Kapitoly'],
    failed: ['The videos could not be loaded. Please try again later.', 'Videa se nepodařilo načíst. Zkuste to prosím později.', 'Die Videos konnten nicht geladen werden. Bitte später erneut versuchen.', 'Impossible de charger les vidéos. Réessayez plus tard.', 'Videozapisi se nisu mogli učitati. Pokušajte ponovno kasnije.', 'A videókat nem sikerült betölteni. Próbálja újra később.', 'Nie udało się wczytać filmów. Spróbuj ponownie później.', 'Videá sa nepodarilo načítať. Skúste to prosím neskôr.'],
};
const CSS = `
.vid-wrap{max-width:1200px;margin:0 auto}.vid video{display:block;width:100%;aspect-ratio:16/9;background:#0f172a;border-radius:8px}
.vid video::cue{background:rgba(0,0,0,.78);color:#fff;font-family:"Segoe UI",Roboto,Arial,sans-serif;font-size:.82em;line-height:1.3}
.vid h3{margin:0 0 4px;font-size:1.15rem}.vid p{margin:0 0 14px}.vid small{color:#6b7280;font-weight:400}
.vid-ch{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px;align-items:center}.vid-ch button{font:inherit;font-size:.9rem;padding:6px 12px;border:1px solid #d1d5db;border-radius:6px;background:#fff;color:#1f2937;cursor:pointer}
.vid-ch button:hover{background:#f3f4f6}.vid-ch button.on{border-color:#2563eb;background:#eff6ff}.vid-ch b{font-weight:600;color:#2563eb;margin-right:6px}
.vid-wrap .vid-list{margin:14px 0 -10px;padding:0;list-style:none}.vid-wrap .vid-list li{margin:0;padding:10px 0;border-top:1px solid #e5e7eb}.vid-list a{font-weight:600}.vid-list small{color:#6b7280}.vid-list span{display:block;margin-top:2px;font-size:.93rem;color:#4b5563}
.vid{scroll-margin-top:12px}.vid .vid-link{margin:14px 0 0}.vid-pic{position:relative}.vid-over{position:absolute;right:16px;top:16px;padding:10px 16px;border-radius:8px;background:#2563eb;color:#fff;font-weight:600;text-decoration:none}.vid-over[hidden]{display:none}.vid-over:hover{background:#1d4ed8}`;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export async function mount(root, lang) {
    if (!document.getElementById('vid-css')) document.head.insertAdjacentHTML('beforeend', `<style id="vid-css">${CSS}</style>`);
    const t = (k) => TEXTS[k][Math.max(0, LANGS.indexOf(lang))], own = (o) => o[lang] || o.en;
    let videos;
    try {
        const r = await fetch(new URL('./videos.json', import.meta.url), { cache: 'no-cache' });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        videos = (await r.json()).videos.filter((v) => /^[a-z0-9-]+$/.test(v.id));
    } catch (e) { console.warn(e); root.innerHTML = `<div class="card">${esc(t('failed'))}</div>`; throw e; }

    root.innerHTML = `<div class="vid-wrap"><div class="card"><h2 data-t="title"></h2><p class="note" data-t="intro" style="margin:0"></p>
<ul class="vid-list">${videos.map((v, i) => `<li data-v="${i}"><a href="#video-${v.id}"></a> <small>${clock(v.length)}</small><span></span></li>`).join('')}</ul></div>${videos.map((v, i) => {
        const at = (name) => esc(new URL(`./${v.id}/${name}?v=${v.v || ''}`, import.meta.url)), to = v.link && videos.find((o) => o.id === v.link.id);
        return `<article class="card vid" id="video-${v.id}" data-v="${i}"><h3></h3><p></p>
<div class="vid-pic"><video controls playsinline preload="none" poster="${at('poster.jpg')}" src="${at('video.mp4')}">${Object.keys(v.title).map((l) => `<track kind="subtitles" srclang="${l}" label="${esc(NAMES[l] || l)}" src="${at(l + '.vtt')}">`).join('')}</video>${to ? `<a class="vid-over" href="#video-${to.id}" hidden></a>` : ''}</div>
<div class="vid-ch"><small data-t="chapters"></small>${v.chapters.map((c) => `<button type="button" data-at="${+c.t}"><b>${clock(c.t)}</b><span></span></button>`).join('')}</div>${to ? `<p class="vid-link"><span></span> <a href="#video-${to.id}"></a></p>` : ''}</article>`;
    }).join('')}</div>`;

    /** Texts and captions only: a video that is playing goes on. */
    function texts() {
        root.querySelectorAll('[data-t]').forEach((el) => { el.textContent = t(el.dataset.t); });
        root.querySelectorAll('.vid-list li').forEach((el) => {
            el.querySelector('a').textContent = own(videos[el.dataset.v].title);
            el.querySelector('span').textContent = own(videos[el.dataset.v].text);
        });
        root.querySelectorAll('.vid').forEach((el) => {
            const v = videos[el.dataset.v], video = el.querySelector('video'), has = v.title[lang] ? lang : 'en';
            el.querySelector('h3').innerHTML = `${esc(own(v.title))} <small>${clock(v.length)}</small>`;
            el.querySelector('p').textContent = own(v.text);
            video.setAttribute('aria-label', own(v.title));
            el.querySelectorAll('.vid-ch span').forEach((s, i) => { s.textContent = own(v.chapters[i].title); });
            const to = el.querySelector('.vid-over') && own(videos.find((o) => o.id === v.link.id).title);
            if (to) { el.querySelector('.vid-over').textContent = `▶ ${to}`; el.querySelector('.vid-link a').textContent = to; el.querySelector('.vid-link span').textContent = own(v.link.text); }
            for (const track of video.textTracks) track.mode = track.language === has ? 'showing' : 'disabled';
        });
    }
    root.addEventListener('click', (e) => {
        if (e.target.closest('.vid-over,.vid-link a')) root.querySelectorAll('video').forEach((v) => v.pause());
        const b = e.target.closest('[data-at]');
        if (!b) return;
        const video = b.closest('.vid').querySelector('video'), go = () => { video.currentTime = +b.dataset.at; };
        if (video.readyState) go(); else video.addEventListener('loadedmetadata', go, { once: true });
        video.play().catch(() => {});
        video.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
    root.querySelectorAll('.vid').forEach((el) => {
        const video = el.querySelector('video'), list = [...el.querySelectorAll('[data-at]')];
        video.addEventListener('timeupdate', () => { const n = list.filter((b) => +b.dataset.at <= video.currentTime + 0.05).length - 1; list.forEach((b, i) => b.classList.toggle('on', i === n)); });
        const over = el.querySelector('.vid-over'), link = videos[el.dataset.v].link;
        if (over) video.addEventListener('timeupdate', () => { over.hidden = video.currentTime < link.from || video.currentTime > link.to; });
        video.addEventListener('play', () => root.querySelectorAll('video').forEach((o) => { if (o !== video) o.pause(); }));
    });
    // Another tab of the page hides the video, but would not stop it.
    addEventListener('hashchange', () => { if (!/^#video(s$|-)/.test(location.hash)) root.querySelectorAll('video').forEach((v) => v.pause()); });
    texts();
    // Opened by a link straight to one video: it exists only now.
    if (location.hash.startsWith('#video-')) document.getElementById(location.hash.slice(1))?.scrollIntoView();
    return { setLang(l) { lang = l; texts(); } };
}
