# AI Chess Opening Coach (Monochrome Trainer)

เว็บแอปฝึกเปิดเกมหมากรุกสากลสไตล์ GothamChess (โทนสีขาว-ดำแบบ X.com + เลย์เอาต์แบบ Chess.com)  
ทำงานแบบ **Zero-Token** ด้วยตำรา JSON ในเครื่อง + Stockfish WASM และเรียกใช้ Gemini API เฉพาะตอนเดินพลาดหนักหรือกดขอคำอธิบาย

## วิธีเอาขึ้น GitHub Pages แล้วเล่นได้ทันที
1. อัปโหลดไฟล์ทั้งหมดในโฟลเดอร์นี้ขึ้น Repository บน GitHub
2. ไปที่ **Settings -> Pages** ของ Repository แล้วเลือก Branch `main` (Folder `/ (root)`) กด Save
3. เปิดลิงก์ GitHub Pages ที่ได้มา — **สามารถเล่น Queen's Gambit (+ Elephant Trap) และ Caro-Kann Defense ได้ทันทีโดยไม่ต้องใช้ API Key!**
4. *(ตัวเลือก)* หากต้องการใช้ปุ่ม **✦ Explain Move (AI)**:
   - กดปุ่ม **⚙ Settings** มุมขวาบนของหน้าเว็บ
   - วาง `Gemini API Key` ของคุณ (เก็บไว้ใน `localStorage` บนเบราว์เซอร์ของคุณเท่านั้น) แล้วกดบันทึก
