# 可玩版素材

[雪夜小镇](village.png)和[小花浓](cloud.png)为游戏单独生成的美术原稿，使用内置 image_gen。两张效果图只用于视觉参考，网页从 [public/games/encore](../../../front/public/games/encore) 加载 WebP 文件。九阶挂饰沿用同一张透明图集，在绘制时按各自的圆心独立取样，避免请求九次图片。

## 雪夜小镇

参考 [play.png](play.png)。

```text
Use case: precise-object-edit. Isolate and expand ONLY THE WINTER VILLAGE SCENERY BACKGROUND from this Hanasaki Nou game mockup into a standalone 16:10 wide landscape game background painting. REMOVE ALL overlays including UI, text, symbols, flower lantern meter, dashed lines, wire, glass panel, ribbons, coins, wood frame, characters, balls, mascot, chips, scores, typography, logos and buttons. Repaint the empty areas seamlessly. Edge to edge original illustration only. Snowy Christmas eve in an alpine fairy village at night. Make the outer left and right thirds beautifully detailed storybook anime art like the reference, with magical snow-covered cottages with honey-lit windows, a tall illuminated outdoor Christmas fir tree on the left, glowing snow-covered gazebo on the right, and small street lamps, soft snow drifts in foreground. Frame just the two upper corners with delicate wisteria blossoms laden with snow. Vast clean natural deep midnight-indigo to periwinkle gradient sky with icy stars and tiny snow flecks in top 60%, a clear dreamy moon glows on upper left. Central third is uncluttered, very tranquil, mostly empty indigo sky above distant snowy rooftops nestled along the very bottom, lit by golden windows. Compose to look lovely when center cropped to portrait too. Match exactly the reference drawing style and warm light. Magical depth and crisp hand painted details. NO PEOPLE NO TEXT NO UI no frame.
```

## 小花浓

参考[观众设定图](../xiaohuanong/小花浓-直播间观众设定图.png)。

```text
Use case: background-extraction. Extract only the single front view straw hat little cloud from the left middle of the provided mascot reference sheet. Exactly reproduce that adorable ivory floating puffy cloud with two blue oval eyes, no mouth, peach curl, coral blush, dotted flower freckles, two small detached feather wings and jagged big straw hat with navy ribbon, purple flowers, thick brown outline. One character alone completely centered, landscape 3:2, transparent background, clean high quality sticker, no other elements, no words, no marks, no shadows.
```
