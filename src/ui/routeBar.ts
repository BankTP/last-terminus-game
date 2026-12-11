import { routeNodes, routeEnd, ASH_START, ASH_END, type Branch } from '../game/route';

/** Strip map across the top: nodes of the demo route and the ship's position. */
export class RouteBar {
  private readonly track = document.getElementById('route-track')!;
  private readonly ship = document.getElementById('route-ship')!;
  private readonly ash = document.getElementById('route-ash')!;
  private readonly remain = document.getElementById('route-remain')!;
  private readonly chase = document.getElementById('chase')!;
  private readonly chaseFill = document.getElementById('chase-fill')!;
  private branch: Branch | undefined = undefined;

  update(distance: number, branch: Branch, chaseGauge: number | null): void {
    const end = routeEnd(branch);
    if (branch !== this.branch) {
      this.branch = branch;
      this.track.querySelectorAll('.route-node').forEach((n) => n.remove());
      for (const n of routeNodes(branch)) {
        const d = document.createElement('div');
        d.className = 'route-node';
        d.style.left = `${(n.at / end) * 100}%`;
        const dot = document.createElement('span');
        dot.className = 'dot';
        const lbl = document.createElement('span');
        lbl.className = 'lbl';
        lbl.textContent = n.id === 'B' && branch ? `${n.name} (${branch === 'shortcut' ? 'ทางลัด' : 'ทางอ้อม'})` : n.name;
        d.append(dot, lbl);
        this.track.appendChild(d);
      }
      const showAsh = branch === 'shortcut';
      this.ash.style.display = showAsh ? 'block' : 'none';
      if (showAsh) {
        this.ash.style.left = `${(ASH_START / end) * 100}%`;
        this.ash.style.width = `${((ASH_END - ASH_START) / end) * 100}%`;
      }
    }
    this.ship.style.left = `${Math.min(1, distance / end) * 100}%`;
    this.remain.textContent = `เหลือ ${Math.max(0, Math.round(end - distance)).toLocaleString()} m`;
    this.chase.classList.toggle('hidden', chaseGauge === null);
    if (chaseGauge !== null) this.chaseFill.style.width = `${chaseGauge * 100}%`;
  }
}
