# Changelog

Every release of `mantis`, newest first, written by the release from its conventional commits.

## 0.3.0

Released 2026-12-12.

### Features

- **core:** add optional policies for Oxlint, Knip and dependency-cruiser [#42](https://github.com/avi2d/mantis/pull/42)
- **core:** skip explicitly listed generated files in comment checks [#41](https://github.com/avi2d/mantis/pull/41)

## 0.2.0

Released 2026-12-09.

### Features

- **core:** publish @avi2dg/mantis to npm [#39](https://github.com/avi2d/mantis/pull/39)
- **core:** publish Core as a commit-pinned tarball on GitHub Releases [#38](https://github.com/avi2d/mantis/pull/38)
- **core:** check the no-mistakes Validation record in PR descriptions [#37](https://github.com/avi2d/mantis/pull/37)
- **core:** add native dependency-cruiser preset [#30](https://github.com/avi2d/mantis/pull/30)
- **core:** check pull request description headings [#32](https://github.com/avi2d/mantis/pull/32)
- **core:** add repetition gate for duplicate growth with jscpd [#31](https://github.com/avi2d/mantis/pull/31)
- **core:** add optional Stylelint preset [#29](https://github.com/avi2d/mantis/pull/29)
- **core:** add optional Knip preset for unused exports [#28](https://github.com/avi2d/mantis/pull/28)
- **core:** add secrets and advisories gates [#25](https://github.com/avi2d/mantis/pull/25)

### Fixes

- override vulnerable minimatch resolution [#36](https://github.com/avi2d/mantis/pull/36)
- **core:** report matching ranges and scan coverage in the repetition gate [#33](https://github.com/avi2d/mantis/pull/33)

## 0.1.0

Released 2026-12-03.

### Features

- **core:** add optional Oxlint preset with Mantis rule plugins [#23](https://github.com/avi2d/mantis/pull/23)
- **core:** check declared docs and code policy [#22](https://github.com/avi2d/mantis/pull/22)
- **browser:** publish @avi2dg/mantis-browser to npm [#21](https://github.com/avi2d/mantis/pull/21)
- **core:** install and run the comments gate on committed files [#20](https://github.com/avi2d/mantis/pull/20)
- **browser:** add strict asset policy for initial-load checks [#19](https://github.com/avi2d/mantis/pull/19)
- **browser:** let the browser plan set the viewport size [#14](https://github.com/avi2d/mantis/pull/14)
- **browser:** add opt-in asset check for failed requests and HTTP errors [#16](https://github.com/avi2d/mantis/pull/16)
- **browser:** add pixel comparison check [#11](https://github.com/avi2d/mantis/pull/11)
- **browser:** add layout shift check to mantis-browser [#10](https://github.com/avi2d/mantis/pull/10)
- **browser:** add page weight check [#9](https://github.com/avi2d/mantis/pull/9)
- **browser:** add motion check to mantis-browser [#8](https://github.com/avi2d/mantis/pull/8)
- **browser:** add contrast check for text axe-core leaves undecided [#7](https://github.com/avi2d/mantis/pull/7)
- **browser:** check Tab reachability, focus indicators, and traps [#6](https://github.com/avi2d/mantis/pull/6)
- **browser:** check declared routes in headless Chromium [#5](https://github.com/avi2d/mantis/pull/5)
- **browser:** declare each route's built file in the browser plan [#3](https://github.com/avi2d/mantis/pull/3)
- **browser:** add packed mantis-browser command [#2](https://github.com/avi2d/mantis/pull/2)

### Fixes

- **browser:** give every pixel route its own files [#13](https://github.com/avi2d/mantis/pull/13)
- **browser:** count iframes and shadow hosts with tabindex=0 as reached by Tab [#12](https://github.com/avi2d/mantis/pull/12)
