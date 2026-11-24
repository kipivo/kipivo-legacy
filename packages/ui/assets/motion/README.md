# Project anatomy

Editable MotionHarness Standard scene for the Web brand illustration. From this directory, run `mh open` to scrub the six-second cycle in Studio. To inspect sample frames without opening Studio:

```sh
mh preview --times '[0,0.35,0.8,1.35,2,5.35]' --contact-sheet --output-dir .tmp/review
```

Edit the plate geometry, palette and keyframes in [the shared SVG](src/assembly.svg). The homepage plays the 1.7-second `#hero` sequence once. The design guide at `/docs/design-guide` and the authentication pages play the 1.6-second `#intro` sequence. With reduced motion enabled these pages load the static image. In Studio, [the scene adapter](src/scene.ts) plays the homepage sequence, holds on the assembled plates and reverses the sequence to close the loop.
