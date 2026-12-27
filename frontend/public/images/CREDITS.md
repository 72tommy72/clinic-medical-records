# Image and font credits

## Images

| File | What it is | Source | Licence |
| --- | --- | --- | --- |
| `medrecords-logo.svg` | The clinic mark in the app bar and on the sign-in screen | Drawn for this project (a rounded square and a cross in the design's own colours) | Project asset |

No image is loaded from a remote URL, and no third-party API key is used.

### Portraits (`public/images/people/`)

The demo doctors and patients are seeded demo accounts, so their portraits are licensed
stock photos used as demo data, not photographs of real patients or real members of staff.
All are from Pexels under the [Pexels licence](https://www.pexels.com/license/) (free to
use, no attribution required; credited here anyway). Each file is a 400x400 crop served
from Pexels' own CDN at build time, never hotlinked at runtime.

| File | Photo ID | Title | Source page |
| --- | --- | --- | --- |
| `sara-hassan.jpg` | 32254667 | Confident Female Doctor in White Coat with Stethoscope | https://www.pexels.com/photo/confident-female-doctor-in-white-coat-with-stethoscope-32254667/ |
| `laila-ibrahim.jpg` | 7904457 | Portrait of Doctor | https://www.pexels.com/photo/portrait-of-doctor-7904457/ |
| `youssef-mahmoud.jpg` | 32205061 | Portrait of Confident Young Doctor with Stethoscope | https://www.pexels.com/photo/portrait-of-confident-young-doctor-with-stethoscope-32205061/ |
| `karim-adel.jpg` | 13156759 | A Man in White Uniform Holding a Stethoscope while Posing at the Camera | https://www.pexels.com/photo/a-man-in-white-uniform-holding-a-stethoscope-while-posing-at-the-camera-13156759/ |
| `omar-samir.jpg` | 6829574 | Portrait of a Smiling Man | https://www.pexels.com/photo/portrait-of-a-smiling-man-6829574/ |
| `mona-nabil.jpg` | 15162040 | Smiling Woman Portrait | https://www.pexels.com/photo/smiling-woman-portrait-15162040/ |
| `ahmed-kamal.jpg` | 7705905 | Portrait of a Man in a Blue Shirt Smiling | https://www.pexels.com/photo/portrait-of-a-man-in-a-blue-shirt-smiling-7705905/ |
| `sara-saad.jpg` | 30004320 | Professional Headshot of Smiling Woman in Black Top | https://www.pexels.com/photo/professional-headshot-of-smiling-woman-in-black-top-30004320/ |
| `youssef-farouk.jpg` | 8217536 | A Man with a Blank White Shirt | https://www.pexels.com/photo/a-man-with-a-blank-white-shirt-8217536/ |
| `laila-hassan.jpg` | 29847694 | Casual Portrait of Smiling Woman in Studio | https://www.pexels.com/photo/casual-portrait-of-smiling-woman-in-studio-29847694/ |
| `karim-mahmoud.jpg` | 37537773 | Portrait of Smiling Man in Casual Black T-Shirt | https://www.pexels.com/photo/portrait-of-smiling-man-in-casual-black-t-shirt-37537773/ |
| `nour-ibrahim.jpg` | 37356982 | Casual Indoor Portrait of a Smiling Woman | https://www.pexels.com/photo/casual-indoor-portrait-of-a-smiling-woman-37356982/ |
| `hassan-adel.jpg` | 37537775 | Smiling man in black t-shirt portrait | https://www.pexels.com/photo/smiling-man-in-black-t-shirt-portrait-37537775/ |
| `salma-fathy.jpg` | 15329397 | Portrait of Woman | https://www.pexels.com/photo/portrait-of-woman-15329397/ |
| `mostafa-samir.jpg` | 28494844 | Casual Portrait of Smiling Man in Studio | https://www.pexels.com/photo/casual-portrait-of-smiling-man-in-studio-28494844/ |
| `hana-nabil.jpg` | 37138515 | Casual Portrait of Smiling Woman in Jeans | https://www.pexels.com/photo/casual-portrait-of-smiling-woman-in-jeans-37138515/ |

A person keeps the same photo everywhere: `src/lib/portraits.ts` maps each seeded person
to their file, and anyone without a photo (or whose photo fails to load) falls back to the
initials avatar.

## Fonts

Both fonts are self-hosted under `public/fonts/` so the app renders the same offline.

| Font | Use | Licence |
| --- | --- | --- |
| Inter (400, 500, 600, 700) | All interface text, as in the design | SIL Open Font License 1.1 |
| Material Symbols Outlined | Interface icons, as in the design | Apache License 2.0 |
