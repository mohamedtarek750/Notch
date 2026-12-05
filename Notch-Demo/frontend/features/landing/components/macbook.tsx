import type { ReactNode } from "react";
import { Lock } from "lucide-react";
import { Spark } from "./brand";

/**
 * A laptop drawn in CSS: aluminium lid, glass bezel with the camera notch, a browser window
 * on screen and the base below. `screen` fills the browser's page area; `overlay` covers the
 * whole display (used for the welcome screen before the browser appears).
 */
export function MacBook({ title, screen, overlay }: { title: string; screen: ReactNode; overlay?: ReactNode }) {
  return (
    <div className="nl-mac">
      <div className="nl-mac__lid">
        <div className="nl-mac__bezel">
          <div className="nl-mac__display">
            <div className="nl-mac__menubar" aria-hidden="true">
              <span className="nl-mac__menu"><Spark className="nl-mac__menu-mark" /><b>Notch</b><i>File</i><i>View</i><i>Window</i></span>
              <span className="nl-mac__menu nl-mac__menu--end"><i className="nl-mac__battery" /><i>10:24</i></span>
            </div>
            <div className="nl-mac__toolbar" aria-hidden="true">
              <span className="nl-mac__lights"><i /><i /><i /></span>
              <span className="nl-mac__address"><Lock className="nl-mac__lock" />{title}</span>
            </div>
            <div className="nl-mac__page">{screen}</div>
            {overlay}
            <span className="nl-mac__glare" aria-hidden="true" />
          </div>
          <span className="nl-mac__notch" aria-hidden="true"><i /></span>
        </div>
      </div>
      <div className="nl-mac__hinge" aria-hidden="true" />
      <div className="nl-mac__base" aria-hidden="true"><span className="nl-mac__scoop" /></div>
      <div className="nl-mac__floor" aria-hidden="true" />
    </div>
  );
}
