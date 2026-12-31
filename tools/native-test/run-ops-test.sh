#!/bin/sh
# Compiles frontend/lib/native/ops.ts and runs its assertions (node, no extra packages).
set -e
here=$(cd "$(dirname "$0")" && pwd)
out=$(mktemp -d)
(cd "$here/../../frontend" && npx tsc lib/native/ops.ts lib/native/shapeTween.ts lib/native/library.ts lib/native/colour.ts lib/native/names.ts lib/native/points.ts lib/native/props.ts lib/native/handles.ts lib/native/pieces.ts --outDir "$out" --module commonjs --target es2020 --skipLibCheck --moduleResolution node)
cp "$here/ops.test.js" "$out/test.js"
node "$out/test.js"
cp "$here/library.test.js" "$out/library.test.js"
node "$out/library.test.js"
cp "$here/colour.test.js" "$out/colour.test.js"
node "$out/colour.test.js"
cp "$here/names.test.js" "$out/names.test.js"
node "$out/names.test.js"
cp "$here/points.test.js" "$out/points.test.js"
node "$out/points.test.js"
cp "$here/pieces.test.js" "$out/pieces.test.js"
node "$out/pieces.test.js"
cp "$here/props.test.js" "$out/props.test.js"
node "$out/props.test.js"
cp "$here/handles.test.js" "$out/handles.test.js"
node "$out/handles.test.js"

# tweens made in the editor: the layer's keyframe helpers, and the player-side code that makes them play
(cd "$here/../../frontend" && npx tsc lib/symbolKeys.ts --outDir "$out" --module commonjs --target es2020 --skipLibCheck --moduleResolution node --jsx preserve --baseUrl . --paths null >/dev/null 2>&1 || true)
cp "$here/keys_tween.test.js" "$here/bridge_tween.test.js" "$out/"
[ -f "$out/lib/symbolKeys.js" ] && cp "$out/lib/symbolKeys.js" "$out/symbolKeys.js"
node "$out/keys_tween.test.js"
node "$here/bridge_tween.test.js"

# old per-feature edits converted into native timelines
(cd "$here/../../frontend" && npx tsc lib/native/legacy.ts --outDir "$out" --module commonjs --target es2020 --skipLibCheck --moduleResolution node)
cp "$here/legacy.test.js" "$out/legacy.test.js"
node "$out/legacy.test.js"

# the Pencil: sharp corners kept, few points (lib/drawing.ts fitCurve)
(cd "$here/../../frontend" && npx tsc lib/drawing.ts --outDir "$out/pencil" --module commonjs --target es2020 --skipLibCheck --moduleResolution node >/dev/null 2>&1 || true)
cp "$here/pencil.test.js" "$out/pencil/pencil.test.js"
node "$out/pencil/pencil.test.js"
cp "$here/smooth.test.js" "$out/pencil/smooth.test.js"
node "$out/pencil/smooth.test.js"
cp "$here/direct.test.js" "$out/pencil/direct.test.js"
node "$out/pencil/direct.test.js"

# the Colour Dropper: Illustrator's Eyedropper looks (lib/eyedropper.ts)
(cd "$here/../../frontend" && npx tsc lib/eyedropper.ts --outDir "$out/eyedropper" --module commonjs --target es2020 --skipLibCheck --moduleResolution node >/dev/null 2>&1 || true)
cp "$here/eyedropper.test.js" "$out/eyedropper/lib/eyedropper.test.js"
node "$out/eyedropper/lib/eyedropper.test.js"

# Object › Expand: lines as filled shapes covering exactly what they painted (lib/expand.ts)
(cd "$here/../../frontend" && npx tsc lib/expand.ts --outDir "$out/expand" --module commonjs --target es2020 --skipLibCheck --moduleResolution node >/dev/null 2>&1 || true)
cp "$here/expand.test.js" "$out/expand/expand.test.js"
node "$out/expand/expand.test.js"

# the Eraser: what is left of fills and lines, point by point (lib/eraser.ts, lib/native/eraseShape.ts)
(cd "$here/../../frontend" && npx tsc lib/eraser.ts lib/native/eraseShape.ts --outDir "$out/eraser" --module commonjs --target es2020 --skipLibCheck --moduleResolution node >/dev/null 2>&1 || true)
cp "$here/eraser.test.js" "$out/eraser/eraser.test.js"
node "$out/eraser/eraser.test.js"

# the Scissors: lines really open, the part between two cuts comes away (lib/native/cutShape.ts, lib/drawing.ts)
(cd "$here/../../frontend" && npx tsc lib/native/cutShape.ts lib/drawing.ts --outDir "$out/cut" --module commonjs --target es2020 --skipLibCheck --moduleResolution node >/dev/null 2>&1 || true)
cp "$here/cut.test.js" "$out/cut/cut.test.js"
node "$out/cut/cut.test.js"

# the renderer's browser bundle must match the sources
node "$here/build-native-bundle.js" --check

# Auto rig's names
(cd "$here/../../frontend" && npx tsc lib/rig.ts --outDir "$out/rig" --module commonjs --target es2020 --skipLibCheck --moduleResolution node --baseUrl . --paths null >/dev/null 2>&1 || true)
cp "$here/rig.test.js" "$out/rig/"
node "$out/rig/rig.test.js"

# Auto rig's Move up: a character's fixes (lib/native/fixes)
(cd "$here/../../frontend" && npx tsc lib/native/fixes.ts lib/native/names.ts --outDir "$out/fixes" --module commonjs --target es2020 --skipLibCheck --moduleResolution node >/dev/null 2>&1 || true)
cp "$here/fixes.test.js" "$out/fixes/"
node "$out/fixes/fixes.test.js"

# Edit multiple frames and Onion skin markers, onion skins between them, Shift-drag straight moves (lib/frameMarks.ts, lib/drawing.ts)
(cd "$here/../../frontend" && npx tsc lib/frameMarks.ts lib/drawing.ts --outDir "$out/marks" --module commonjs --target es2020 --skipLibCheck --moduleResolution node >/dev/null 2>&1 || true)
cp "$here/frame_marks.test.js" "$out/marks/frame_marks.test.js"
node "$out/marks/frame_marks.test.js"

# Swap: Match color against main, Auto synchronize (lib/swapColours.ts, lib/native/ops.ts)
(cd "$here/../../frontend" && npx tsc lib/swapColours.ts lib/native/ops.ts --outDir "$out/swap" --module commonjs --target es2020 --skipLibCheck --moduleResolution node)
cp "$here/swap_colours.test.js" "$out/swap/"
node "$out/swap/swap_colours.test.js"

# Line weights of shapes enlarged in Animate (lib/fla/xfl.ts keepWeights), also in edits saved before (lib/native/weights.ts)
(cd "$here/../../frontend" && npx tsc lib/native/weights.ts --outDir "$out/weights" --module commonjs --target es2020 --skipLibCheck --moduleResolution node)
cp "$here/weights.test.js" "$out/weights/"
node "$out/weights/weights.test.js"

# Swap: the whole arm with its movement (lib/armSwap.ts)
(cd "$here/../../frontend" && npx tsc lib/armSwap.ts --outDir "$out/arm" --module commonjs --target es2020 --skipLibCheck --moduleResolution node >/dev/null 2>&1 || true)
# (the panel's pictures and the file loading are not part of these: left empty)
echo "" > "$out/arm/poseThumbs.js"; echo "" > "$out/arm/swapParts.js"
cp "$here/arm_swap.test.js" "$out/arm/"
node "$out/arm/arm_swap.test.js"

# Convert to Symbol and Break Apart inside a pose (lib/native/symbolize.ts)
(cd "$here/../../frontend" && npx tsc lib/native/symbolize.ts --outDir "$out/symbolize" --module commonjs --target es2020 --skipLibCheck --moduleResolution node)
cp "$here/symbolize.test.js" "$out/symbolize/native/"
node "$out/symbolize/native/symbolize.test.js"
