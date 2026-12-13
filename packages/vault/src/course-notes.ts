import { courseNoteSchema, type CourseNote, type CourseNoteCommand } from "../../contracts/src/student-course-notes.js";
import { hashValue } from "../../core/src/collection.js";
import type { ObjectStorePort } from "./object-store.js";

type Write = Extract<CourseNoteCommand, { action: "create" | "save" }>;
export class NoteConflict extends Error {}

export class CourseNotes {
  private constructor(private readonly objects: ObjectStorePort, private readonly scope: string,
    private readonly courseId: string) {}

  static async forCourse(objects: ObjectStorePort, tenantId: string, userId: string, courseId: string) {
    return new CourseNotes(objects, await hashValue(["course-notes", tenantId, userId, courseId]), courseId);
  }

  private get prefix() { return "course-notes/" + this.scope + "/"; }

  private async load(noteId: string) {
    if (!/^[a-f0-9]{64}$/.test(noteId)) throw new Error("invalid note id");
    const stored = await this.objects.get(this.prefix + noteId);
    if (!stored) return null;
    const record = JSON.parse(new TextDecoder().decode(stored.body));
    const note = courseNoteSchema.parse(record.note);
    if (record.scope !== this.scope || note.courseId !== this.courseId || note.noteId !== noteId)
      throw new Error("invalid note ownership");
    return { note, etag: stored.etag };
  }

  async read(noteId: string) { return (await this.load(noteId))?.note ?? null; }

  async list(cursor?: string) {
    if (!this.objects.listPage) throw new Error("course note listing unavailable");
    const page = await this.objects.listPage(this.prefix, cursor, 20);
    const notes = await Promise.all(page.keys.map(async key => {
      if (!key.startsWith(this.prefix)) throw new Error("invalid note list scope");
      const note = await this.read(key.slice(this.prefix.length));
      if (!note) throw new Error("note listing changed");
      return { noteId: note.noteId, title: note.title, revisionId: note.revisionId };
    }));
    return { notes, cursor: page.cursor };
  }

  async write(command: Write, authorize: () => Promise<void>): Promise<CourseNote | null> {
    const creating = command.action === "create";
    const noteId = creating ? await hashValue([this.scope, command.requestId]) : command.noteId;
    const previous = creating ? null : command.expectedRevisionId;
    const revisionId = await hashValue([this.scope, noteId, previous, command.requestId, command.title, command.body]);
    const current = await this.load(noteId);
    if (current?.note.revisionId === revisionId) return current.note;
    if (!creating && !current) return null;
    if ((current?.note.revisionId ?? null) !== previous) throw new NoteConflict();
    const note = { courseId: this.courseId, noteId, revisionId, title: command.title, body: command.body };
    const bytes = new TextEncoder().encode(JSON.stringify({ scope: this.scope, note }));
    await authorize();
    const stored = await this.objects.putIfMatch(this.prefix + noteId, bytes, current?.etag ?? null);
    if (!stored) {
      const winner = await this.read(noteId);
      if (winner?.revisionId === revisionId) return winner;
      throw new NoteConflict();
    }
    return note;
  }
}
