/* ============ zoom suppression (pinch + trackpad) ============
   The viewport meta (maximum-scale / user-scalable=no) already
   stops pinch zoom in the iPhone in-app browser and home-screen
   launches; these handlers are the backstop for engines that
   ignore it. Only the zoom gestures themselves are swallowed:
   gesturestart/gesturechange are iOS's pinch events, a two-finger
   touchmove is the pinch drag (single-finger scrolling passes
   through untouched), and ctrl+wheel is the desktop trackpad
   pinch. Double-tap zoom is handled by touch-action:
   manipulation in the CSS — never by eating touchend, which
   would also eat the click on fast repeat taps (the rate
   steppers are tapped in quick succession). The diagram
   viewports with − / ＋ buttons are the one exception to
   "no pinch": their controller reads the two pointers
   itself and zooms the diagram around the pinch centre
   (setupDiagramView), while these handlers keep the page
   itself from ever zooming underneath it. */
document.addEventListener("gesturestart", function (e) { e.preventDefault(); }, { passive: false });
document.addEventListener("gesturechange", function (e) { e.preventDefault(); }, { passive: false });
document.addEventListener("touchmove", function (e) { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
document.addEventListener("wheel", function (e) { if (e.ctrlKey) e.preventDefault(); }, { passive: false });
