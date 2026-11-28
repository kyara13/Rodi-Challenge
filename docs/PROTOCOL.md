# Photo protocol (level 3: tread depth)

Designed so a receptionist can do it in under 30 seconds per tyre, with nothing but a euro coin.

## What you need

- A euro coin: 1 € (23.25 mm) by default, or set `COIN=50c` (24.25 mm), `2eur`, `20c` or `10c` in `.env`. The coin is the ruler: its size in the photo sets the mm/px scale, so the distance to the tyre doesn't matter.

## Steps

1. **Push the coin edge-first into a main groove**, as deep as it goes, with its face towards you (the coin stands upright in the groove, parallel to the groove).
2. **Crouch so the camera is level with the tread surface**, 20-30 cm away, looking straight at the coin face.
3. Frame it so **the coin is at least a quarter of the photo width** and the rib in front of the coin is visible. The rubber in front hides the part of the coin that is inside the groove.
4. Take the photo. No flash if it causes glare on the coin.
5. Repeat for the 3 zones: **inner, centre, outer**. In the app each zone has its own photo button, so the order can't get mixed up. For the grading script, name the files with the zone (see below); unnamed files are read in the order inner, centre, outer.
6. Check the overlay under the photo: red circle on the coin, line on the tread surface. If either is wrong, retake or type the gauge reading.

Faster alternative: put 3 coins in the 3 zones and take one photo with all of them, inner on the left.

## Why it works

The part of the coin you can see is the coin diameter minus the groove depth:

```
depth_mm = coin_diameter_mm × (1 − visible_height_px / coin_diameter_px)
```

The coin diameter in pixels is measured from the visible arc (circle fit), so every photo carries its own scale.
On synthetic photos the error is about 0.1 mm when the coin is 120 px wide or more.

## File naming for the grading script

One tyre per subfolder, or a shared prefix before `_`:

```
tread_photos/
  car1-DI_inner.jpg  car1-DI_center.jpg  car1-DI_outer.jpg
  car1-DD/ inner.jpg center.jpg outer.jpg
```

Names containing `inner/int`, `center/centre/centro`, `outer/ext` are sorted into the right zone automatically.
