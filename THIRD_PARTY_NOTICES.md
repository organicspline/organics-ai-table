# Third-party notices

The code of this project is under the [Apache License 2.0](LICENSE). It uses the parts below, which keep their own licenses. This list was made from the license files of the sources and from the link map of a public firmware build with ESP-IDF v5.5.5.

- [In this repository](#in-this-repository)
- [In the finished firmware](#in-the-finished-firmware)
- [Only downloaded or used on your Mac](#only-downloaded-or-used-on-your-mac)
- [License texts](#license-texts)

## In this repository

Only fonts, the text of the Code of Conduct and four rules in [tools/gitleaks.toml](tools/gitleaks.toml) come from others. The Code of Conduct names its source at its end. All fonts are under the SIL Open Font License 1.1, and the license text lies next to each one in [firmware/main/fonts](firmware/main/fonts). They were reduced to the characters the display needs, some to one weight or only the digits.

| Files | Copyright | License text |
|---|---|---|
| `Barlow-Medium.ttf`, `BarlowCondensed-SemiBold.ttf` | 2017 The Barlow Project Authors | [Barlow-OFL.txt](firmware/main/fonts/Barlow-OFL.txt) |
| `ChakraPetch-SemiBold.ttf` | 2018 The Chakra Petch Project Authors | [ChakraPetch-OFL.txt](firmware/main/fonts/ChakraPetch-OFL.txt) |
| `Nunito-SemiBold.ttf`, `Nunito-ExtraBold.ttf` | 2014 The Nunito Project Authors | [Nunito-OFL.txt](firmware/main/fonts/Nunito-OFL.txt) |
| `OrganicsMono-Medium.ttf`, `OrganicsSans-Medium.ttf` | 2017 and 2019 IBM Corp. | [Organics-OFL.txt](firmware/main/fonts/Organics-OFL.txt) |
| `RubikBeastly-Ziffern.ttf` | 2020 The Rubik Filtered Project Authors | [RubikBeastly-OFL.txt](firmware/main/fonts/RubikBeastly-OFL.txt) |
| `RubikBubbles-Regular.ttf` | 2020 The Rubik Filtered Project Authors | [RubikBubbles-OFL.txt](firmware/main/fonts/RubikBubbles-OFL.txt) |
| `RubikWetPaint-Regular.ttf` | 2020 The Rubik Filtered Project Authors | [RubikWetPaint-OFL.txt](firmware/main/fonts/RubikWetPaint-OFL.txt) |
| `SourGummy-ExtraBold.ttf` | 2018 The Sour Gummy Project Authors | [SourGummy-OFL.txt](firmware/main/fonts/SourGummy-OFL.txt) |

Organics Mono and Organics Sans are changed copies of IBM Plex Mono and IBM Plex Sans. Their license reserves the name "Plex", so the copies have another name. IBM has nothing to do with them.

The patch [firmware/patches/lvgl-stack.patch](firmware/patches/lvgl-stack.patch) quotes a few lines of the Waveshare file it changes.

Four rules in [tools/gitleaks.toml](tools/gitleaks.toml) are copied from [gitleaks](https://github.com/gitleaks/gitleaks) v8.30.1, Copyright (c) 2019 Zachary Rice, under the [MIT license](#mit). Only their names were changed.

## In the finished firmware

A firmware file contains the fonts above and compiled code of these parts. Whoever passes on such a file has to pass on these notices too.

| Part | Version | Copyright | License |
|---|---|---|---|
| Display drivers and LVGL port, with our patch for a larger stack | [Waveshare ESP32-S3-Touch-LCD-4.3C](https://github.com/waveshareteam/ESP32-S3-Touch-LCD-4.3C), commit `d3ad460` | 2026 Waveshare | Apache-2.0 |
| Touch driver (`touch.c`, `gt911.c`), part of the same source | same commit | 2015-2024 Espressif Systems | Apache-2.0 |
| [LVGL](https://github.com/lvgl/lvgl) | 9.2.0, from the same source | 2021 LVGL Kft | [MIT](#lvgl) |
| stb_truetype (with changes by htcw) and stb_rect_pack, in LVGL | 1.26, 1.01 | 2017 Sean Barrett | [MIT](#mit) or public domain |
| printf, in LVGL | - | 2014-2019 Marco Paland, PALANDesign Hannover | [MIT](#mit) |
| Cubic bezier calculation, in LVGL (from [bezier-easing](https://github.com/gre/bezier-easing)) | - | 2014 Gaëtan Renaudeau | [MIT](#mit) |
| Montserrat Medium 14, the built-in font of LVGL | 7.200 | Copyright 2011 The Montserrat Project Authors (https://github.com/JulietaUla/Montserrat) | SIL OFL 1.1 |
| Symbols from Font Awesome 5 Free in the same font | 5 | Fonticons, Inc. | SIL OFL 1.1 |
| [ESP-IDF](https://github.com/espressif/esp-idf) with its bootloader | v5.5.5 | 2015-2023 Espressif Systems | Apache-2.0 |
| FreeRTOS kernel | in ESP-IDF | 2021 Amazon.com, Inc. or its affiliates | [MIT](#mit) |
| Xtensa code of FreeRTOS and the Xtensa HAL | in ESP-IDF | 1999-2019 Cadence Design Systems, Inc., 2003-2013 Tensilica Inc. | [MIT](#mit) |
| cJSON | in ESP-IDF | 2009-2017 Dave Gamble and cJSON contributors | [MIT](#mit) |
| TLSF allocator | in ESP-IDF | 2006-2016 Matthew Conte | [BSD-3-Clause](#bsd-3-clause) |
| Mbed TLS, only Base64 | in ESP-IDF | The Mbed TLS Contributors | Apache-2.0 (also offered under GPL-2.0-or-later) |
| UBSAN runtime | in ESP-IDF | 2016 Linaro Limited, Jiří Zárevúcky | [BSD-2-Clause](#bsd-2-clause) |
| Newlib (C library) | from the compiler of ESP-IDF | Red Hat, the University of California and others | [several free licenses](#newlib) |
| libgcc and libstdc++ | GCC 14.2.0 | Free Software Foundation, Inc. | GPL-3.0 with the [GCC Runtime Library Exception 3.1](https://www.gnu.org/licenses/gcc-exception-3.1.html), which allows this use |

The text of the Apache License 2.0 is in [LICENSE](LICENSE). The text of the SIL Open Font License 1.1 is in every `*-OFL.txt` named above. A release has all of these together in `FONT_LICENSES.txt`.

The setup values for the microphone chip in `firmware/main/mic.c` follow the data sheet of the ES7210 and the driver of Espressif.

## Only downloaded or used on your Mac

None of this is in this repository or in the firmware. [docs/network.md](docs/network.md) says when it is downloaded.

| Part | Who fetches it | License |
|---|---|---|
| [esptool](https://github.com/espressif/esptool) 5.7.0 by Espressif | `table.mjs flash`, with a fixed checksum. It runs as a program of its own. | GPL-2.0-or-later |
| Waveshare sources with LVGL, see above | `firmware/tools/fetch-vendor.sh`, only for building the firmware | Apache-2.0, MIT |
| ESP-IDF with its tools | you, only for building the firmware | Apache-2.0 and others |
| [mlx-whisper](https://pypi.org/project/mlx-whisper/) 0.4.3 | you, only for speech recognition | MIT, its parts have licenses of their own |
| Whisper model [mlx-community/whisper-large-v3-turbo](https://huggingface.co/mlx-community/whisper-large-v3-turbo) | you, only for speech recognition | The page of this converted model names no license. The [original by OpenAI](https://huggingface.co/openai/whisper-large-v3-turbo) is under MIT. |
| ffmpeg, uv | you, through Homebrew, only for speech recognition | GPL, Apache-2.0 or MIT |
| Node.js, Apple's Command Line Tools, T3 Code, Tailscale | you | see each product |

## License texts

### MIT

The copyright lines are above, in the table or next to the part.

```text
Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

### LVGL

```text
MIT licence
Copyright (c) 2021 LVGL Kft

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the “Software”), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED “AS IS”, WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```

### BSD-3-Clause

TLSF: Copyright (c) 2006-2016, Matthew Conte. All rights reserved.

```text
Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice,
   this list of conditions and the following disclaimer.
2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.
3. Neither the name of the copyright holder nor the names of its contributors
   may be used to endorse or promote products derived from this software
   without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

### BSD-2-Clause

```text
Copyright (c) 2016, Linaro Limited
Modified for HelenOS use by Jiří Zárevúcky.
Adaptations for ESP-IDF Copyright (c) 2020 Espressif Systems (Shanghai) Co. Ltd.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice,
this list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice,
this list of conditions and the following disclaimer in the documentation
and/or other materials provided with the distribution.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE
ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE
LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR
CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF
SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS
INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN
CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE)
ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE
POSSIBILITY OF SUCH DAMAGE.
```

### Newlib

Newlib collects code from many authors. These are the notices of the parts that make up most of what the firmware uses. The [complete file](https://github.com/espressif/esp-idf/blob/v5.5.5/components/newlib/COPYING.NEWLIB) is in ESP-IDF.

```text
(1) Red Hat Incorporated

Copyright (c) 1994-2009  Red Hat, Inc. All rights reserved.

This copyrighted material is made available to anyone wishing to use,
modify, copy, or redistribute it subject to the terms and conditions
of the BSD License.   This program is distributed in the hope that
it will be useful, but WITHOUT ANY WARRANTY expressed or implied,
including the implied warranties of MERCHANTABILITY or FITNESS FOR
A PARTICULAR PURPOSE.  A copy of this license is available at
http://www.opensource.org/licenses. Any Red Hat trademarks that are
incorporated in the source code or documentation are not subject to
the BSD License and may only be used or replicated with the express
permission of Red Hat, Inc.

(2) University of California, Berkeley

Copyright (c) 1981-2000 The Regents of the University of California.
All rights reserved.

Redistribution and use in source and binary forms, with or without modification,
are permitted provided that the following conditions are met:

    * Redistributions of source code must retain the above copyright notice,
      this list of conditions and the following disclaimer.
    * Redistributions in binary form must reproduce the above copyright notice,
      this list of conditions and the following disclaimer in the documentation
      and/or other materials provided with the distribution.
    * Neither the name of the University nor the names of its contributors
      may be used to endorse or promote products derived from this software
      without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED.
IN NO EVENT SHALL THE COPYRIGHT OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT,
INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT
NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR
PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY,
WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE)
ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY
OF SUCH DAMAGE.

(3) David M. Gay (AT&T 1991, Lucent 1998)

The author of this software is David M. Gay.

Copyright (c) 1991 by AT&T.

Permission to use, copy, modify, and distribute this software for any
purpose without fee is hereby granted, provided that this entire notice
is included in all copies of any software which is or includes a copy
or modification of this software and in all copies of the supporting
documentation for such software.

THIS SOFTWARE IS BEING PROVIDED "AS IS", WITHOUT ANY EXPRESS OR IMPLIED
WARRANTY.  IN PARTICULAR, NEITHER THE AUTHOR NOR AT&T MAKES ANY
REPRESENTATION OR WARRANTY OF ANY KIND CONCERNING THE MERCHANTABILITY
OF THIS SOFTWARE OR ITS FITNESS FOR ANY PARTICULAR PURPOSE.

-------------------------------------------------------------------

The author of this software is David M. Gay.

Copyright (C) 1998-2001 by Lucent Technologies
All Rights Reserved

Permission to use, copy, modify, and distribute this software and
its documentation for any purpose and without fee is hereby
granted, provided that the above copyright notice appear in all
copies and that both that the copyright notice and this
permission notice and warranty disclaimer appear in supporting
documentation, and that the name of Lucent or any of its entities
not be used in advertising or publicity pertaining to
distribution of the software without specific, written prior
permission.

LUCENT DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE,
INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS.
IN NO EVENT SHALL LUCENT OR ANY OF ITS ENTITIES BE LIABLE FOR ANY
SPECIAL, INDIRECT OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER
IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION,
ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF
THIS SOFTWARE.

(7) Sun Microsystems

Copyright (C) 1993 by Sun Microsystems, Inc. All rights reserved.

Developed at SunPro, a Sun Microsystems, Inc. business.
Permission to use, copy, modify, and distribute this
software is freely granted, provided that this notice is preserved.
```
