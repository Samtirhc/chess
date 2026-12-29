"""
Batch Opening Generator CLI
Usage:
  pip install python-chess google-genai
  set GEMINI_API_KEY=your_api_key
  python scripts/generate_opening.py --id italian-game --title "Italian Game" --moves "e4 e5 Nf3 Nc6 Bc4" --color w
"""
import argparse
import json
import os
import chess
from google import genai


def normalize_fen(fen: str) -> str:
    return " ".join(fen.split(" ")[:4])


def build_nodes_skeleton(moves_str: str, player_color: str):
    board = chess.Board()
    nodes = []
    for san in moves_str.split():
        turn_color = "w" if board.turn == chess.WHITE else "b"
        move = board.parse_san(san)
        board.push(move)
        if turn_color == player_color:
            nodes.append({
                "fen": normalize_fen(board.fen()),
                "san": san,
            })
    return nodes


def main():
    parser = argparse.ArgumentParser(description="Generate opening JSON in 1 Gemini API call")
    parser.add_argument("--id", required=True, help="Opening ID (e.g., italian-game)")
    parser.add_argument("--title", required=True, help="Opening Title")
    parser.add_argument("--category", default="openings", help="Category ID")
    parser.add_argument("--difficulty", type=int, default=1, help="1=Easy, 2=Medium, 3=Hard")
    parser.add_argument("--color", default="w", choices=["w", "b"], help="Player color")
    parser.add_argument("--moves", required=True, help="Space-separated SAN moves")
    args = parser.parse_args()

    skeleton = build_nodes_skeleton(args.moves, args.color)
    client = genai.Client(api_key=os.environ.get("GEMINI_API_KEY"))

    prompt = f"""
สร้างไฟล์ JSON ตำราหมากรุกสากลภาษาไทยสไตล์ GothamChess สำหรับ "{args.title}"
รายการตาเดินของผู้เล่น: {json.dumps(skeleton, ensure_ascii=False)}
ตอบกลับเป็น JSON Object ที่มี key เป็น "overview" (1 ประโยค) และ "nodes" (object ที่ key เป็น fen และมี fields: san, tag [Mainline|Key Idea|Trap Alert], must_memorize [bool], coach_speech [ภาษาไทย 2 ประโยค], next_plan [ภาษาไทย 1 ประโยค], opponent_replies [array])
"""
    res = client.models.generate_content(model="gemini-2.5-flash", contents=prompt)
    raw = res.text.strip().removeprefix("```json").removesuffix("```").strip()
    generated = json.loads(raw)

    output = {
        "id": args.id,
        "title": args.title,
        "category": args.category,
        "difficulty": args.difficulty,
        "player_color": args.color,
        "overview": generated.get("overview", ""),
        "nodes": generated.get("nodes", {}),
    }

    os.makedirs("data/openings", exist_ok=True)
    out_path = os.path.join("data", "openings", f"{args.id}.json")
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(output, f, ensure_ascii=False, indent=2)

    print(f"Saved: {out_path}")


if __name__ == "__main__":
    main()
