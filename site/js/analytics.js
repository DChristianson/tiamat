// Google Analytics, on the published site only: the same stream as the owner's other GitHub Pages sites
// (vcs-lisp, pitfall-revizited, nice-catch, tbd). A copy served from anywhere else (a local build, file://,
// a fork's own Pages) loads nothing and sends nothing.
//
// The site only counts visits. Google's tag defaults to every consent setting granted, so the ad settings
// are denied here: analytics storage stays granted, so the tag sets its first-party _ga cookies and tells
// visits apart. Google signals and ad personalization are off.
//
// What it sends is the page's address without its query or hash (?rom=, ?lock and the like stay here), its
// title, and what Google's tag collects about any visit (browser, screen, rough location from the IP
// address). The privacy notice on the landing page (index.html#privacy) says the same: change both together.
(function () {
    if (location.hostname !== 'dchristianson.github.io') return;
    var id = 'G-7PSQ7XN3RG';
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    // the consent default has to be queued before 'js' and 'config'
    window.gtag('consent', 'default', {
        ad_storage: 'denied',
        ad_user_data: 'denied',
        ad_personalization: 'denied',
        analytics_storage: 'granted'
    });
    window.gtag('js', new Date());
    window.gtag('config', id, {
        page_location: location.origin + location.pathname,
        allow_google_signals: false,
        allow_ad_personalization_signals: false
    });
    var tag = document.createElement('script');
    tag.async = true;
    tag.src = 'https://www.googletagmanager.com/gtag/js?id=' + id;
    document.head.appendChild(tag);
})();
