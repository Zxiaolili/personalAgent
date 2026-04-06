import type { InputModule } from "./types.js";

export class InputModuleRegistry {
  private readonly map = new Map<string, InputModule>();

  register(module: InputModule): void {
    this.map.set(module.id, module);
  }

  get(id: string): InputModule | undefined {
    return this.map.get(id);
  }

  list(): { id: string; description: string }[] {
    return [...this.map.values()].map((m) => ({ id: m.id, description: m.description }));
  }
}
