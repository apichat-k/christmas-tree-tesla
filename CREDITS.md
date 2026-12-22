# ที่มาของสิ่งที่นำมาใช้

| สิ่งที่ใช้ | รุ่น | สัญญาอนุญาต | ที่อยู่ใน repo |
|---|---|---|---|
| [Three.js](https://github.com/mrdoob/three.js) | ดู `package-lock.json` | MIT | รวมตอน build |
| [MediaPipe Tasks Vision](https://www.npmjs.com/package/@mediapipe/tasks-vision) (โค้ดและ WASM) | 0.10.35 | Apache-2.0 | `public/mediapipe/vision_wasm_module_internal.*` |
| [MediaPipe Gesture Recognizer](https://ai.google.dev/edge/mediapipe/solutions/vision/gesture_recognizer) (โมเดล float16 v1) | 1 | Apache-2.0 | `public/mediapipe/gesture_recognizer.task` |
| [Anuphan](https://github.com/cadsondemak/Anuphan) โดย Cadson Demak | Fontsource 5.3.1 | SIL OFL 1.1 (`src/fonts/OFL.txt`) | `src/fonts/` |
| สูตร tone mapping AgX ของ Troy Sobotka แบบประมาณค่าโดย [Benjamin Wrensch](https://iolite-engine.com/blog_posts/minimal_agx_implementation) | – | MIT | `src/shaders/stage.ts` |

ต้นไม้ ของตกแต่ง พื้นผิว และแสงทั้งหมดสร้างด้วยโค้ดใน repo นี้ ไม่ได้ใช้โมเดล 3D, texture หรือ HDRI จากภายนอก

## ห้ามอัปเดต MediaPipe เป็น 1.0.0 ขึ้นไป

ตั้งแต่ 1.0.0 ไลบรารีนี้ส่งสถิติการใช้งานไปที่ `odml.pa.googleapis.com` ซึ่งขัดกับข้อกำหนดว่าไม่มี analytics
จึงล็อกไว้ที่ 0.10.35 ซึ่งตรวจแล้วว่าไม่มีโค้ดส่วนนั้น
