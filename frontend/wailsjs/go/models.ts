export namespace agent {
	
	export class Deliverable {
	    path: string;
	    size: number;
	    type: string;
	
	    static createFrom(source: any = {}) {
	        return new Deliverable(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.path = source["path"];
	        this.size = source["size"];
	        this.type = source["type"];
	    }
	}
	export class PlanItem {
	    text: string;
	    done: boolean;
	    note?: string;
	    id?: string;
	    after?: string[];
	
	    static createFrom(source: any = {}) {
	        return new PlanItem(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.text = source["text"];
	        this.done = source["done"];
	        this.note = source["note"];
	        this.id = source["id"];
	        this.after = source["after"];
	    }
	}
	export class ScheduledPrompt {
	    id: string;
	    prompt: string;
	    schedule: string;
	    note?: string;
	    session?: string;
	    enabled: boolean;
	    // Go type: time
	    next_run?: any;
	    // Go type: time
	    last_run?: any;
	    running: boolean;
	
	    static createFrom(source: any = {}) {
	        return new ScheduledPrompt(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.prompt = source["prompt"];
	        this.schedule = source["schedule"];
	        this.note = source["note"];
	        this.session = source["session"];
	        this.enabled = source["enabled"];
	        this.next_run = this.convertValues(source["next_run"], null);
	        this.last_run = this.convertValues(source["last_run"], null);
	        this.running = source["running"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class StandingEvent {
	    source: string;
	    kind?: string;
	    payload: string;
	    // Go type: time
	    at: any;
	
	    static createFrom(source: any = {}) {
	        return new StandingEvent(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.source = source["source"];
	        this.kind = source["kind"];
	        this.payload = source["payload"];
	        this.at = this.convertValues(source["at"], null);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class Wake {
	    id: string;
	    responsibility_id: string;
	    kind: string;
	    reason?: string;
	    event?: StandingEvent;
	    session_id: string;
	    run_id: string;
	    // Go type: time
	    started_at: any;
	    // Go type: time
	    ended_at?: any;
	    usage?: domain.TokenUsage;
	    tool_calls: number;
	    error?: string;
	    notified: number;
	
	    static createFrom(source: any = {}) {
	        return new Wake(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.responsibility_id = source["responsibility_id"];
	        this.kind = source["kind"];
	        this.reason = source["reason"];
	        this.event = this.convertValues(source["event"], StandingEvent);
	        this.session_id = source["session_id"];
	        this.run_id = source["run_id"];
	        this.started_at = this.convertValues(source["started_at"], null);
	        this.ended_at = this.convertValues(source["ended_at"], null);
	        this.usage = this.convertValues(source["usage"], domain.TokenUsage);
	        this.tool_calls = source["tool_calls"];
	        this.error = source["error"];
	        this.notified = source["notified"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}

}

export namespace app {
	
	export class ActionOptions {
	    confirmed: boolean;
	    sessionId: string;
	    label: string;
	
	    static createFrom(source: any = {}) {
	        return new ActionOptions(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.confirmed = source["confirmed"];
	        this.sessionId = source["sessionId"];
	        this.label = source["label"];
	    }
	}
	export class AgentJoin {
	    code: string;
	    // Go type: time
	    expiresAt: any;
	    commands: string[];
	    error?: string;
	
	    static createFrom(source: any = {}) {
	        return new AgentJoin(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.code = source["code"];
	        this.expiresAt = this.convertValues(source["expiresAt"], null);
	        this.commands = source["commands"];
	        this.error = source["error"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class AgentLinkOptions {
	    Core: string;
	    Token: string;
	    Name: string;
	    TLS: boolean;
	    Version: string;
	
	    static createFrom(source: any = {}) {
	        return new AgentLinkOptions(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Core = source["Core"];
	        this.Token = source["Token"];
	        this.Name = source["Name"];
	        this.TLS = source["TLS"];
	        this.Version = source["Version"];
	    }
	}
	export class AgentReport {
	    push: boolean;
	    telegram: boolean;
	
	    static createFrom(source: any = {}) {
	        return new AgentReport(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.push = source["push"];
	        this.telegram = source["telegram"];
	    }
	}
	export class AgentReportEntry {
	    agent: string;
	    name: string;
	    kind: string;
	    message: string;
	    // Go type: time
	    at: any;
	
	    static createFrom(source: any = {}) {
	        return new AgentReportEntry(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.agent = source["agent"];
	        this.name = source["name"];
	        this.kind = source["kind"];
	        this.message = source["message"];
	        this.at = this.convertValues(source["at"], null);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class AgentSpec {
	    id: string;
	    name: string;
	    glyph?: string;
	    hue?: string;
	    goal: string;
	    watch?: string[];
	    attention?: string;
	    never?: string[];
	    auto?: string[];
	    ask?: string[];
	    forbid?: string[];
	    allConnectors: boolean;
	    connectors?: string[];
	    cron?: string;
	    everyMinutes?: number;
	    scanEveryMinutes?: number;
	    report: AgentReport;
	    maxWakesPerDay?: number;
	    hookSecret?: string;
	    // Go type: time
	    createdAt: any;
	
	    static createFrom(source: any = {}) {
	        return new AgentSpec(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.glyph = source["glyph"];
	        this.hue = source["hue"];
	        this.goal = source["goal"];
	        this.watch = source["watch"];
	        this.attention = source["attention"];
	        this.never = source["never"];
	        this.auto = source["auto"];
	        this.ask = source["ask"];
	        this.forbid = source["forbid"];
	        this.allConnectors = source["allConnectors"];
	        this.connectors = source["connectors"];
	        this.cron = source["cron"];
	        this.everyMinutes = source["everyMinutes"];
	        this.scanEveryMinutes = source["scanEveryMinutes"];
	        this.report = this.convertValues(source["report"], AgentReport);
	        this.maxWakesPerDay = source["maxWakesPerDay"];
	        this.hookSecret = source["hookSecret"];
	        this.createdAt = this.convertValues(source["createdAt"], null);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class AgentView {
	    id: string;
	    name: string;
	    glyph?: string;
	    hue?: string;
	    goal: string;
	    watch?: string[];
	    attention?: string;
	    never?: string[];
	    auto?: string[];
	    ask?: string[];
	    forbid?: string[];
	    allConnectors: boolean;
	    connectors?: string[];
	    cron?: string;
	    everyMinutes?: number;
	    scanEveryMinutes?: number;
	    report: AgentReport;
	    maxWakesPerDay?: number;
	    hookSecret?: string;
	    // Go type: time
	    createdAt: any;
	    paused: boolean;
	    pausedReason?: string;
	    notes?: string;
	    running?: agent.Wake;
	    lastWake?: agent.Wake;
	    // Go type: time
	    nextDue?: any;
	    nextDueKind?: string;
	    wakesToday: number;
	    hookPath?: string;
	    waitingFor?: string;
	
	    static createFrom(source: any = {}) {
	        return new AgentView(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.glyph = source["glyph"];
	        this.hue = source["hue"];
	        this.goal = source["goal"];
	        this.watch = source["watch"];
	        this.attention = source["attention"];
	        this.never = source["never"];
	        this.auto = source["auto"];
	        this.ask = source["ask"];
	        this.forbid = source["forbid"];
	        this.allConnectors = source["allConnectors"];
	        this.connectors = source["connectors"];
	        this.cron = source["cron"];
	        this.everyMinutes = source["everyMinutes"];
	        this.scanEveryMinutes = source["scanEveryMinutes"];
	        this.report = this.convertValues(source["report"], AgentReport);
	        this.maxWakesPerDay = source["maxWakesPerDay"];
	        this.hookSecret = source["hookSecret"];
	        this.createdAt = this.convertValues(source["createdAt"], null);
	        this.paused = source["paused"];
	        this.pausedReason = source["pausedReason"];
	        this.notes = source["notes"];
	        this.running = this.convertValues(source["running"], agent.Wake);
	        this.lastWake = this.convertValues(source["lastWake"], agent.Wake);
	        this.nextDue = this.convertValues(source["nextDue"], null);
	        this.nextDueKind = source["nextDueKind"];
	        this.wakesToday = source["wakesToday"];
	        this.hookPath = source["hookPath"];
	        this.waitingFor = source["waitingFor"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class AttentionItem {
	    level: string;
	    kind: string;
	    title: string;
	    detail?: string;
	    // Go type: time
	    at?: any;
	    zone?: string;
	    place?: string;
	    ref?: string;
	    open?: string;
	
	    static createFrom(source: any = {}) {
	        return new AttentionItem(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.level = source["level"];
	        this.kind = source["kind"];
	        this.title = source["title"];
	        this.detail = source["detail"];
	        this.at = this.convertValues(source["at"], null);
	        this.zone = source["zone"];
	        this.place = source["place"];
	        this.ref = source["ref"];
	        this.open = source["open"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class CCActivitySession {
	    id: string;
	    project?: string;
	    state: string;
	    wait?: string;
	    tool?: string;
	    tools: number;
	    // Go type: time
	    since: any;
	    // Go type: time
	    started: any;
	    // Go type: time
	    last: any;
	
	    static createFrom(source: any = {}) {
	        return new CCActivitySession(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.project = source["project"];
	        this.state = source["state"];
	        this.wait = source["wait"];
	        this.tool = source["tool"];
	        this.tools = source["tools"];
	        this.since = this.convertValues(source["since"], null);
	        this.started = this.convertValues(source["started"], null);
	        this.last = this.convertValues(source["last"], null);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class CCActivity {
	    working: number;
	    waiting: number;
	    idle: number;
	    sessions: CCActivitySession[];
	    // Go type: time
	    at: any;
	
	    static createFrom(source: any = {}) {
	        return new CCActivity(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.working = source["working"];
	        this.waiting = source["waiting"];
	        this.idle = source["idle"];
	        this.sessions = this.convertValues(source["sessions"], CCActivitySession);
	        this.at = this.convertValues(source["at"], null);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class CCDelivery {
	    via: string;
	    immediate: boolean;
	    note?: string;
	
	    static createFrom(source: any = {}) {
	        return new CCDelivery(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.via = source["via"];
	        this.immediate = source["immediate"];
	        this.note = source["note"];
	    }
	}
	export class CCPresence {
	    away: boolean;
	    at?: string;
	
	    static createFrom(source: any = {}) {
	        return new CCPresence(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.away = source["away"];
	        this.at = source["at"];
	    }
	}
	export class CCReplyRequest {
	    agent: string;
	    session: string;
	    text: string;
	
	    static createFrom(source: any = {}) {
	        return new CCReplyRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.agent = source["agent"];
	        this.session = source["session"];
	        this.text = source["text"];
	    }
	}
	export class CCSession {
	    agent: string;
	    cli?: string;
	    session: string;
	    host?: string;
	    project?: string;
	    cwd?: string;
	    state: string;
	    text?: string;
	    // Go type: time
	    at: any;
	
	    static createFrom(source: any = {}) {
	        return new CCSession(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.agent = source["agent"];
	        this.cli = source["cli"];
	        this.session = source["session"];
	        this.host = source["host"];
	        this.project = source["project"];
	        this.cwd = source["cwd"];
	        this.state = source["state"];
	        this.text = source["text"];
	        this.at = this.convertValues(source["at"], null);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class CLIActivity {
	    working: number;
	    waiting: number;
	    idle: number;
	    sessions: CCActivitySession[];
	    // Go type: time
	    at: any;
	    source: string;
	
	    static createFrom(source: any = {}) {
	        return new CLIActivity(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.working = source["working"];
	        this.waiting = source["waiting"];
	        this.idle = source["idle"];
	        this.sessions = this.convertValues(source["sessions"], CCActivitySession);
	        this.at = this.convertValues(source["at"], null);
	        this.source = source["source"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class UsageWindow {
	    label: string;
	    percent: number;
	    resetsAt?: number;
	
	    static createFrom(source: any = {}) {
	        return new UsageWindow(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.label = source["label"];
	        this.percent = source["percent"];
	        this.resetsAt = source["resetsAt"];
	    }
	}
	export class CLIPlanStatus {
	    cli: string;
	    machine?: string;
	    plan?: string;
	    account?: string;
	    limited?: boolean;
	    limitKind?: string;
	    limitReason?: string;
	    resetsAt?: number;
	    windows?: UsageWindow[];
	    tokensToday?: number;
	
	    static createFrom(source: any = {}) {
	        return new CLIPlanStatus(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.cli = source["cli"];
	        this.machine = source["machine"];
	        this.plan = source["plan"];
	        this.account = source["account"];
	        this.limited = source["limited"];
	        this.limitKind = source["limitKind"];
	        this.limitReason = source["limitReason"];
	        this.resetsAt = source["resetsAt"];
	        this.windows = this.convertValues(source["windows"], UsageWindow);
	        this.tokensToday = source["tokensToday"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class CLIRunEvent {
	    seq: number;
	    // Go type: time
	    at: any;
	    kind: string;
	    text?: string;
	    tool?: string;
	    detail?: string;
	    callId?: string;
	    failed?: boolean;
	    images?: string[];
	
	    static createFrom(source: any = {}) {
	        return new CLIRunEvent(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.seq = source["seq"];
	        this.at = this.convertValues(source["at"], null);
	        this.kind = source["kind"];
	        this.text = source["text"];
	        this.tool = source["tool"];
	        this.detail = source["detail"];
	        this.callId = source["callId"];
	        this.failed = source["failed"];
	        this.images = source["images"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class CLIRun {
	    id: string;
	    thread: string;
	    agent: string;
	    prompt: string;
	    cwd: string;
	    model?: string;
	    session?: string;
	    ask: boolean;
	    chat?: string;
	    queen?: boolean;
	    remote?: string;
	    remoteRun?: string;
	    origin?: string;
	    pid?: number;
	    resumed?: number;
	    paused?: string;
	    base?: string;
	    branch?: string;
	    worktree?: boolean;
	    repoRoot?: string;
	    readOnly?: boolean;
	    state: string;
	    // Go type: time
	    started: any;
	    // Go type: time
	    ended?: any;
	    summary?: string;
	    error?: string;
	    in: number;
	    out: number;
	    cache: number;
	    costUsd: number;
	    tools: number;
	    events?: CLIRunEvent[];
	
	    static createFrom(source: any = {}) {
	        return new CLIRun(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.thread = source["thread"];
	        this.agent = source["agent"];
	        this.prompt = source["prompt"];
	        this.cwd = source["cwd"];
	        this.model = source["model"];
	        this.session = source["session"];
	        this.ask = source["ask"];
	        this.chat = source["chat"];
	        this.queen = source["queen"];
	        this.remote = source["remote"];
	        this.remoteRun = source["remoteRun"];
	        this.origin = source["origin"];
	        this.pid = source["pid"];
	        this.resumed = source["resumed"];
	        this.paused = source["paused"];
	        this.base = source["base"];
	        this.branch = source["branch"];
	        this.worktree = source["worktree"];
	        this.repoRoot = source["repoRoot"];
	        this.readOnly = source["readOnly"];
	        this.state = source["state"];
	        this.started = this.convertValues(source["started"], null);
	        this.ended = this.convertValues(source["ended"], null);
	        this.summary = source["summary"];
	        this.error = source["error"];
	        this.in = source["in"];
	        this.out = source["out"];
	        this.cache = source["cache"];
	        this.costUsd = source["costUsd"];
	        this.tools = source["tools"];
	        this.events = this.convertValues(source["events"], CLIRunEvent);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class ChannelList {
	    channels: backend.ChannelView[];
	    public_url?: string;
	    types: string[];
	    events: string[];
	
	    static createFrom(source: any = {}) {
	        return new ChannelList(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.channels = this.convertValues(source["channels"], backend.ChannelView);
	        this.public_url = source["public_url"];
	        this.types = source["types"];
	        this.events = source["events"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class ChannelTestResult {
	    ok: boolean;
	    error?: string;
	    channel: backend.ChannelView;
	
	    static createFrom(source: any = {}) {
	        return new ChannelTestResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.ok = source["ok"];
	        this.error = source["error"];
	        this.channel = this.convertValues(source["channel"], backend.ChannelView);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class ChatPage {
	    turns: backend.ChatTurn[];
	    start: number;
	    total: number;
	    more: boolean;
	
	    static createFrom(source: any = {}) {
	        return new ChatPage(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.turns = this.convertValues(source["turns"], backend.ChatTurn);
	        this.start = source["start"];
	        this.total = source["total"];
	        this.more = source["more"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class JoinEndpoint {
	    ip: string;
	    url: string;
	    label: string;
	    kind: string;
	
	    static createFrom(source: any = {}) {
	        return new JoinEndpoint(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.ip = source["ip"];
	        this.url = source["url"];
	        this.label = source["label"];
	        this.kind = source["kind"];
	    }
	}
	export class CodingSSHHost {
	    alias: string;
	    hostName?: string;
	    user?: string;
	    alreadyLinked?: boolean;
	
	    static createFrom(source: any = {}) {
	        return new CodingSSHHost(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.alias = source["alias"];
	        this.hostName = source["hostName"];
	        this.user = source["user"];
	        this.alreadyLinked = source["alreadyLinked"];
	    }
	}
	export class FleetMachine {
	    name: string;
	    host: string;
	    os: string;
	    arch: string;
	    kind: string;
	    version?: string;
	    clis: string[];
	    working: number;
	    idle: number;
	    online: boolean;
	    // Go type: time
	    connectedAt?: any;
	    // Go type: time
	    lastSeen?: any;
	
	    static createFrom(source: any = {}) {
	        return new FleetMachine(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.host = source["host"];
	        this.os = source["os"];
	        this.arch = source["arch"];
	        this.kind = source["kind"];
	        this.version = source["version"];
	        this.clis = source["clis"];
	        this.working = source["working"];
	        this.idle = source["idle"];
	        this.online = source["online"];
	        this.connectedAt = this.convertValues(source["connectedAt"], null);
	        this.lastSeen = this.convertValues(source["lastSeen"], null);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class CodingToolTry {
	    ok: boolean;
	    ms: number;
	    text?: string;
	    reason?: string;
	    // Go type: time
	    at: any;
	
	    static createFrom(source: any = {}) {
	        return new CodingToolTry(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.ok = source["ok"];
	        this.ms = source["ms"];
	        this.text = source["text"];
	        this.reason = source["reason"];
	        this.at = this.convertValues(source["at"], null);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class FleetCLIInfo {
	    id: string;
	    name: string;
	    kind: string;
	    installed: boolean;
	    off?: boolean;
	    path?: string;
	    override?: string;
	    version?: string;
	    model?: string;
	    command?: string;
	    installCmd?: string;
	    tried?: CodingToolTry;
	
	    static createFrom(source: any = {}) {
	        return new FleetCLIInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.kind = source["kind"];
	        this.installed = source["installed"];
	        this.off = source["off"];
	        this.path = source["path"];
	        this.override = source["override"];
	        this.version = source["version"];
	        this.model = source["model"];
	        this.command = source["command"];
	        this.installCmd = source["installCmd"];
	        this.tried = this.convertValues(source["tried"], CodingToolTry);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class CodingFleetView {
	    enabled: boolean;
	    hostName: string;
	    local: FleetCLIInfo[];
	    machines: FleetMachine[];
	    sshHosts: CodingSSHHost[];
	    joinEndpoints: JoinEndpoint[];
	    doorReady: boolean;
	    doorError?: string;
	
	    static createFrom(source: any = {}) {
	        return new CodingFleetView(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.enabled = source["enabled"];
	        this.hostName = source["hostName"];
	        this.local = this.convertValues(source["local"], FleetCLIInfo);
	        this.machines = this.convertValues(source["machines"], FleetMachine);
	        this.sshHosts = this.convertValues(source["sshHosts"], CodingSSHHost);
	        this.joinEndpoints = this.convertValues(source["joinEndpoints"], JoinEndpoint);
	        this.doorReady = source["doorReady"];
	        this.doorError = source["doorError"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class CodingGitBranch {
	    name: string;
	    current: boolean;
	    upstream?: string;
	    worktree?: string;
	    updatedAt?: string;
	
	    static createFrom(source: any = {}) {
	        return new CodingGitBranch(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.current = source["current"];
	        this.upstream = source["upstream"];
	        this.worktree = source["worktree"];
	        this.updatedAt = source["updatedAt"];
	    }
	}
	export class CodingGitCommitResult {
	    sha: string;
	    subject: string;
	    pushed: boolean;
	    output?: string;
	
	    static createFrom(source: any = {}) {
	        return new CodingGitCommitResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.sha = source["sha"];
	        this.subject = source["subject"];
	        this.pushed = source["pushed"];
	        this.output = source["output"];
	    }
	}
	export class CodingGitDiffResult {
	    diff: string;
	    truncated?: boolean;
	    files: number;
	    add: number;
	    del: number;
	
	    static createFrom(source: any = {}) {
	        return new CodingGitDiffResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.diff = source["diff"];
	        this.truncated = source["truncated"];
	        this.files = source["files"];
	        this.add = source["add"];
	        this.del = source["del"];
	    }
	}
	export class CodingGitFile {
	    path: string;
	    oldPath?: string;
	    status: string;
	    staged: boolean;
	    unstaged: boolean;
	    untracked: boolean;
	    add: number;
	    del: number;
	    binary?: boolean;
	
	    static createFrom(source: any = {}) {
	        return new CodingGitFile(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.path = source["path"];
	        this.oldPath = source["oldPath"];
	        this.status = source["status"];
	        this.staged = source["staged"];
	        this.unstaged = source["unstaged"];
	        this.untracked = source["untracked"];
	        this.add = source["add"];
	        this.del = source["del"];
	        this.binary = source["binary"];
	    }
	}
	export class CodingGitPR {
	    number: number;
	    title: string;
	    url: string;
	    state: string;
	    draft?: boolean;
	
	    static createFrom(source: any = {}) {
	        return new CodingGitPR(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.number = source["number"];
	        this.title = source["title"];
	        this.url = source["url"];
	        this.state = source["state"];
	        this.draft = source["draft"];
	    }
	}
	export class CodingGitSnapshot {
	    isGit: boolean;
	    cwd: string;
	    repoRoot?: string;
	    mainRepoRoot?: string;
	    isWorktree?: boolean;
	    branch?: string;
	    upstream?: string;
	    head?: string;
	    headSubject?: string;
	    ahead: number;
	    behind: number;
	    files: CodingGitFile[];
	    totalAdd: number;
	    totalDel: number;
	    hasGh: boolean;
	    pr?: CodingGitPR;
	
	    static createFrom(source: any = {}) {
	        return new CodingGitSnapshot(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.isGit = source["isGit"];
	        this.cwd = source["cwd"];
	        this.repoRoot = source["repoRoot"];
	        this.mainRepoRoot = source["mainRepoRoot"];
	        this.isWorktree = source["isWorktree"];
	        this.branch = source["branch"];
	        this.upstream = source["upstream"];
	        this.head = source["head"];
	        this.headSubject = source["headSubject"];
	        this.ahead = source["ahead"];
	        this.behind = source["behind"];
	        this.files = this.convertValues(source["files"], CodingGitFile);
	        this.totalAdd = source["totalAdd"];
	        this.totalDel = source["totalDel"];
	        this.hasGh = source["hasGh"];
	        this.pr = this.convertValues(source["pr"], CodingGitPR);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class CodingOpenTarget {
	    id: string;
	    label: string;
	    kind: string;
	
	    static createFrom(source: any = {}) {
	        return new CodingOpenTarget(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.label = source["label"];
	        this.kind = source["kind"];
	    }
	}
	export class CodingProject {
	    path: string;
	    name: string;
	    pinned: boolean;
	    isGit: boolean;
	    repoRoot?: string;
	    branch?: string;
	    dirty: number;
	    ahead: number;
	    behind: number;
	    worktrees: number;
	
	    static createFrom(source: any = {}) {
	        return new CodingProject(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.path = source["path"];
	        this.name = source["name"];
	        this.pinned = source["pinned"];
	        this.isGit = source["isGit"];
	        this.repoRoot = source["repoRoot"];
	        this.branch = source["branch"];
	        this.dirty = source["dirty"];
	        this.ahead = source["ahead"];
	        this.behind = source["behind"];
	        this.worktrees = source["worktrees"];
	    }
	}
	
	export class CodingSession {
	    machine?: string;
	    cli: string;
	    session?: string;
	    run?: string;
	    source: string;
	    project?: string;
	    title?: string;
	    state: string;
	    tool?: string;
	    // Go type: time
	    at: any;
	    readable: boolean;
	    replyable: boolean;
	
	    static createFrom(source: any = {}) {
	        return new CodingSession(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.machine = source["machine"];
	        this.cli = source["cli"];
	        this.session = source["session"];
	        this.run = source["run"];
	        this.source = source["source"];
	        this.project = source["project"];
	        this.title = source["title"];
	        this.state = source["state"];
	        this.tool = source["tool"];
	        this.at = this.convertValues(source["at"], null);
	        this.readable = source["readable"];
	        this.replyable = source["replyable"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class CodingThreadStart {
	    agent: string;
	    prompt: string;
	    cwd: string;
	    model: string;
	    ask: boolean;
	    worktree: boolean;
	    branch: string;
	    baseBranch: string;
	
	    static createFrom(source: any = {}) {
	        return new CodingThreadStart(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.agent = source["agent"];
	        this.prompt = source["prompt"];
	        this.cwd = source["cwd"];
	        this.model = source["model"];
	        this.ask = source["ask"];
	        this.worktree = source["worktree"];
	        this.branch = source["branch"];
	        this.baseBranch = source["baseBranch"];
	    }
	}
	export class CodingToolEdit {
	    kind: string;
	    id: string;
	    name?: string;
	    command?: string;
	    model?: string;
	    path?: string;
	    preset?: string;
	
	    static createFrom(source: any = {}) {
	        return new CodingToolEdit(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.kind = source["kind"];
	        this.id = source["id"];
	        this.name = source["name"];
	        this.command = source["command"];
	        this.model = source["model"];
	        this.path = source["path"];
	        this.preset = source["preset"];
	    }
	}
	export class CodingToolOffer {
	    id: string;
	    label: string;
	    binary: string;
	    command?: string;
	    found: boolean;
	    path?: string;
	
	    static createFrom(source: any = {}) {
	        return new CodingToolOffer(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.label = source["label"];
	        this.binary = source["binary"];
	        this.command = source["command"];
	        this.found = source["found"];
	        this.path = source["path"];
	    }
	}
	export class CodingToolRow {
	    id: string;
	    name: string;
	    kind: string;
	    command?: string;
	    model?: string;
	    path?: string;
	    override?: string;
	    version?: string;
	    installed: boolean;
	    off?: boolean;
	    preset?: string;
	    machine?: string;
	    tried?: CodingToolTry;
	
	    static createFrom(source: any = {}) {
	        return new CodingToolRow(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.kind = source["kind"];
	        this.command = source["command"];
	        this.model = source["model"];
	        this.path = source["path"];
	        this.override = source["override"];
	        this.version = source["version"];
	        this.installed = source["installed"];
	        this.off = source["off"];
	        this.preset = source["preset"];
	        this.machine = source["machine"];
	        this.tried = this.convertValues(source["tried"], CodingToolTry);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class CodingTools {
	    enabled: boolean;
	    tools: CodingToolRow[];
	    offers: CodingToolOffer[];
	    machines: string[];
	
	    static createFrom(source: any = {}) {
	        return new CodingTools(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.enabled = source["enabled"];
	        this.tools = this.convertValues(source["tools"], CodingToolRow);
	        this.offers = this.convertValues(source["offers"], CodingToolOffer);
	        this.machines = source["machines"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class CodingWorktreeInfo {
	    path: string;
	    repoRoot: string;
	    branch: string;
	    baseBranch?: string;
	    head?: string;
	    isMain?: boolean;
	    managed?: boolean;
	
	    static createFrom(source: any = {}) {
	        return new CodingWorktreeInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.path = source["path"];
	        this.repoRoot = source["repoRoot"];
	        this.branch = source["branch"];
	        this.baseBranch = source["baseBranch"];
	        this.head = source["head"];
	        this.isMain = source["isMain"];
	        this.managed = source["managed"];
	    }
	}
	export class Conversation {
	    id: string;
	    kind: string;
	    with: string;
	    name?: string;
	    machine?: string;
	    title: string;
	    last?: string;
	    turns: number;
	    at: string;
	    state?: string;
	    source?: string;
	    session: string;
	    run?: string;
	    agent?: string;
	    cwd?: string;
	    replyable: boolean;
	    why?: string;
	
	    static createFrom(source: any = {}) {
	        return new Conversation(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.kind = source["kind"];
	        this.with = source["with"];
	        this.name = source["name"];
	        this.machine = source["machine"];
	        this.title = source["title"];
	        this.last = source["last"];
	        this.turns = source["turns"];
	        this.at = source["at"];
	        this.state = source["state"];
	        this.source = source["source"];
	        this.session = source["session"];
	        this.run = source["run"];
	        this.agent = source["agent"];
	        this.cwd = source["cwd"];
	        this.replyable = source["replyable"];
	        this.why = source["why"];
	    }
	}
	export class ConversationFilter {
	    with: string;
	    query: string;
	    limit: number;
	
	    static createFrom(source: any = {}) {
	        return new ConversationFilter(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.with = source["with"];
	        this.query = source["query"];
	        this.limit = source["limit"];
	    }
	}
	export class ConversationParty {
	    with: string;
	    kind: string;
	    name?: string;
	    machine?: string;
	    count: number;
	
	    static createFrom(source: any = {}) {
	        return new ConversationParty(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.with = source["with"];
	        this.kind = source["kind"];
	        this.name = source["name"];
	        this.machine = source["machine"];
	        this.count = source["count"];
	    }
	}
	export class ConversationList {
	    parties: ConversationParty[];
	    items: Conversation[];
	
	    static createFrom(source: any = {}) {
	        return new ConversationList(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.parties = this.convertValues(source["parties"], ConversationParty);
	        this.items = this.convertValues(source["items"], Conversation);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class ConversationThread {
	    conversation: Conversation;
	    turns: backend.ChatTurn[];
	
	    static createFrom(source: any = {}) {
	        return new ConversationThread(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.conversation = this.convertValues(source["conversation"], Conversation);
	        this.turns = this.convertValues(source["turns"], backend.ChatTurn);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class DesktopResident {
	    startAtLogin: boolean;
	    keepRunning: boolean;
	    loginItem: boolean;
	    restartToApply: boolean;
	    menuBar: boolean;
	    supported: boolean;
	
	    static createFrom(source: any = {}) {
	        return new DesktopResident(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.startAtLogin = source["startAtLogin"];
	        this.keepRunning = source["keepRunning"];
	        this.loginItem = source["loginItem"];
	        this.restartToApply = source["restartToApply"];
	        this.menuBar = source["menuBar"];
	        this.supported = source["supported"];
	    }
	}
	export class DetectedAgent {
	    name: string;
	    label: string;
	    path: string;
	    signedIn?: boolean;
	    canBeDefault: boolean;
	
	    static createFrom(source: any = {}) {
	        return new DetectedAgent(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.label = source["label"];
	        this.path = source["path"];
	        this.signedIn = source["signedIn"];
	        this.canBeDefault = source["canBeDefault"];
	    }
	}
	export class Device {
	    id: string;
	    name: string;
	    token_hash: string;
	    // Go type: time
	    created_at: any;
	    // Go type: time
	    last_seen: any;
	    push_token?: string;
	    push_env?: string;
	    push_provider?: string;
	    // Go type: time
	    push_updated: any;
	
	    static createFrom(source: any = {}) {
	        return new Device(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.token_hash = source["token_hash"];
	        this.created_at = this.convertValues(source["created_at"], null);
	        this.last_seen = this.convertValues(source["last_seen"], null);
	        this.push_token = source["push_token"];
	        this.push_env = source["push_env"];
	        this.push_provider = source["push_provider"];
	        this.push_updated = this.convertValues(source["push_updated"], null);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class DirectReply {
	    conversation: string;
	    text: string;
	    failed: boolean;
	    tools?: string[];
	    task_id?: string;
	    host?: string;
	
	    static createFrom(source: any = {}) {
	        return new DirectReply(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.conversation = source["conversation"];
	        this.text = source["text"];
	        this.failed = source["failed"];
	        this.tools = source["tools"];
	        this.task_id = source["task_id"];
	        this.host = source["host"];
	    }
	}
	export class EngineUsage {
	    mode: string;
	    cli?: string;
	    remote?: boolean;
	    windows?: UsageWindow[];
	    tokens?: number;
	
	    static createFrom(source: any = {}) {
	        return new EngineUsage(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.mode = source["mode"];
	        this.cli = source["cli"];
	        this.remote = source["remote"];
	        this.windows = this.convertValues(source["windows"], UsageWindow);
	        this.tokens = source["tokens"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class FleetAgentMetric {
	    id: string;
	    cli: string;
	    machine?: string;
	    plan?: string;
	    limited?: boolean;
	    limitKind?: string;
	    resetsAt?: number;
	    tokensToday?: number;
	    runsToday?: number;
	    activeRuns?: number;
	    termWorking?: number;
	    termWaiting?: number;
	    termIdle?: number;
	    termTools?: number;
	    doing?: string;
	
	    static createFrom(source: any = {}) {
	        return new FleetAgentMetric(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.cli = source["cli"];
	        this.machine = source["machine"];
	        this.plan = source["plan"];
	        this.limited = source["limited"];
	        this.limitKind = source["limitKind"];
	        this.resetsAt = source["resetsAt"];
	        this.tokensToday = source["tokensToday"];
	        this.runsToday = source["runsToday"];
	        this.activeRuns = source["activeRuns"];
	        this.termWorking = source["termWorking"];
	        this.termWaiting = source["termWaiting"];
	        this.termIdle = source["termIdle"];
	        this.termTools = source["termTools"];
	        this.doing = source["doing"];
	    }
	}
	
	
	export class FleetSessionMetric {
	    agentId: string;
	    cli: string;
	    machine?: string;
	    convId?: string;
	    sessionId?: string;
	    project?: string;
	    title?: string;
	    tail?: string[];
	    state: string;
	    wait?: string;
	    tool?: string;
	    source: string;
	    since?: string;
	    tools?: number;
	    limited?: boolean;
	    limitKind?: string;
	    resetsAt?: number;
	
	    static createFrom(source: any = {}) {
	        return new FleetSessionMetric(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.agentId = source["agentId"];
	        this.cli = source["cli"];
	        this.machine = source["machine"];
	        this.convId = source["convId"];
	        this.sessionId = source["sessionId"];
	        this.project = source["project"];
	        this.title = source["title"];
	        this.tail = source["tail"];
	        this.state = source["state"];
	        this.wait = source["wait"];
	        this.tool = source["tool"];
	        this.source = source["source"];
	        this.since = source["since"];
	        this.tools = source["tools"];
	        this.limited = source["limited"];
	        this.limitKind = source["limitKind"];
	        this.resetsAt = source["resetsAt"];
	    }
	}
	export class FleetOverviewData {
	    tokensToday: number;
	    runsToday: number;
	    failedToday: number;
	    termTools: number;
	    agents: FleetAgentMetric[];
	    sessions: FleetSessionMetric[];
	
	    static createFrom(source: any = {}) {
	        return new FleetOverviewData(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.tokensToday = source["tokensToday"];
	        this.runsToday = source["runsToday"];
	        this.failedToday = source["failedToday"];
	        this.termTools = source["termTools"];
	        this.agents = this.convertValues(source["agents"], FleetAgentMetric);
	        this.sessions = this.convertValues(source["sessions"], FleetSessionMetric);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class HandoffFile {
	    path: string;
	    content: string;
	
	    static createFrom(source: any = {}) {
	        return new HandoffFile(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.path = source["path"];
	        this.content = source["content"];
	    }
	}
	export class HandoffTarget {
	    agent: string;
	    cli: string;
	    label: string;
	    machine: string;
	    mode: string;
	    localRepo?: string;
	    limited?: boolean;
	    limitReason?: string;
	    recommended?: boolean;
	
	    static createFrom(source: any = {}) {
	        return new HandoffTarget(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.agent = source["agent"];
	        this.cli = source["cli"];
	        this.label = source["label"];
	        this.machine = source["machine"];
	        this.mode = source["mode"];
	        this.localRepo = source["localRepo"];
	        this.limited = source["limited"];
	        this.limitReason = source["limitReason"];
	        this.recommended = source["recommended"];
	    }
	}
	export class HandoffPreviewInfo {
	    sourceId: string;
	    sourceKind: string;
	    sourceAgent: string;
	    sourceMachine?: string;
	    sourceTitle?: string;
	    sourceCwd?: string;
	    repoName?: string;
	    branch?: string;
	    dirtyFiles?: number;
	    matchedRepo?: string;
	    targets: HandoffTarget[];
	
	    static createFrom(source: any = {}) {
	        return new HandoffPreviewInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.sourceId = source["sourceId"];
	        this.sourceKind = source["sourceKind"];
	        this.sourceAgent = source["sourceAgent"];
	        this.sourceMachine = source["sourceMachine"];
	        this.sourceTitle = source["sourceTitle"];
	        this.sourceCwd = source["sourceCwd"];
	        this.repoName = source["repoName"];
	        this.branch = source["branch"];
	        this.dirtyFiles = source["dirtyFiles"];
	        this.matchedRepo = source["matchedRepo"];
	        this.targets = this.convertValues(source["targets"], HandoffTarget);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class HandoffRequest {
	    sourceId: string;
	    sourceAgent: string;
	    targetAgent: string;
	    targetModel?: string;
	    instruction?: string;
	    syncDiff: boolean;
	    ask: boolean;
	
	    static createFrom(source: any = {}) {
	        return new HandoffRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.sourceId = source["sourceId"];
	        this.sourceAgent = source["sourceAgent"];
	        this.targetAgent = source["targetAgent"];
	        this.targetModel = source["targetModel"];
	        this.instruction = source["instruction"];
	        this.syncDiff = source["syncDiff"];
	        this.ask = source["ask"];
	    }
	}
	export class HandoffResult {
	    run: CLIRun;
	    threadId: string;
	    conversationId: string;
	    targetAgent: string;
	    mode: string;
	    targetCwd?: string;
	    worktreeBranch?: string;
	    repoRoot?: string;
	    syncNote?: string;
	    patchApplied?: boolean;
	    untrackedCopied?: number;
	
	    static createFrom(source: any = {}) {
	        return new HandoffResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.run = this.convertValues(source["run"], CLIRun);
	        this.threadId = source["threadId"];
	        this.conversationId = source["conversationId"];
	        this.targetAgent = source["targetAgent"];
	        this.mode = source["mode"];
	        this.targetCwd = source["targetCwd"];
	        this.worktreeBranch = source["worktreeBranch"];
	        this.repoRoot = source["repoRoot"];
	        this.syncNote = source["syncNote"];
	        this.patchApplied = source["patchApplied"];
	        this.untrackedCopied = source["untrackedCopied"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class HiveLinkInfo {
	    linked: boolean;
	    url?: string;
	    name?: string;
	    live: boolean;
	    error?: string;
	
	    static createFrom(source: any = {}) {
	        return new HiveLinkInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.linked = source["linked"];
	        this.url = source["url"];
	        this.name = source["name"];
	        this.live = source["live"];
	        this.error = source["error"];
	    }
	}
	export class HiveMembership {
	    joined: boolean;
	    hive?: string;
	    link?: string;
	    name?: string;
	    connected: boolean;
	    unreachable: boolean;
	    error?: string;
	    windowLive: boolean;
	    needsCode?: boolean;
	    localDuties: string[];
	
	    static createFrom(source: any = {}) {
	        return new HiveMembership(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.joined = source["joined"];
	        this.hive = source["hive"];
	        this.link = source["link"];
	        this.name = source["name"];
	        this.connected = source["connected"];
	        this.unreachable = source["unreachable"];
	        this.error = source["error"];
	        this.windowLive = source["windowLive"];
	        this.needsCode = source["needsCode"];
	        this.localDuties = source["localDuties"];
	    }
	}
	export class MemberPulse {
	    name: string;
	    live: boolean;
	    tokens: number;
	    cached: number;
	    rounds: number;
	    calls: number;
	    fails: number;
	    mcp: number;
	    cpu: number;
	    heap: number;
	    tokPerSec: number;
	    doing?: string;
	    round?: number;
	    at: string;
	    ccWorking?: number;
	    ccWaiting?: number;
	
	    static createFrom(source: any = {}) {
	        return new MemberPulse(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.live = source["live"];
	        this.tokens = source["tokens"];
	        this.cached = source["cached"];
	        this.rounds = source["rounds"];
	        this.calls = source["calls"];
	        this.fails = source["fails"];
	        this.mcp = source["mcp"];
	        this.cpu = source["cpu"];
	        this.heap = source["heap"];
	        this.tokPerSec = source["tokPerSec"];
	        this.doing = source["doing"];
	        this.round = source["round"];
	        this.at = source["at"];
	        this.ccWorking = source["ccWorking"];
	        this.ccWaiting = source["ccWaiting"];
	    }
	}
	export class HivePulse {
	    members: MemberPulse[];
	    total: MemberPulse;
	
	    static createFrom(source: any = {}) {
	        return new HivePulse(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.members = this.convertValues(source["members"], MemberPulse);
	        this.total = this.convertValues(source["total"], MemberPulse);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class HostAbility {
	    name: string;
	    about?: string;
	
	    static createFrom(source: any = {}) {
	        return new HostAbility(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.about = source["about"];
	    }
	}
	export class HostAgent {
	    name: string;
	    kind: string;
	    role?: string;
	    about?: string;
	    state: string;
	    activity?: string;
	    version?: string;
	    via?: string;
	    mcp?: string[];
	    skills?: string[];
	    abilities?: HostAbility[];
	    service?: string;
	    unrunnable?: boolean;
	
	    static createFrom(source: any = {}) {
	        return new HostAgent(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.kind = source["kind"];
	        this.role = source["role"];
	        this.about = source["about"];
	        this.state = source["state"];
	        this.activity = source["activity"];
	        this.version = source["version"];
	        this.via = source["via"];
	        this.mcp = source["mcp"];
	        this.skills = source["skills"];
	        this.abilities = this.convertValues(source["abilities"], HostAbility);
	        this.service = source["service"];
	        this.unrunnable = source["unrunnable"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class Host {
	    id: string;
	    name: string;
	    hostname?: string;
	    kind: string;
	    os?: string;
	    arch?: string;
	    parent?: string;
	    state: string;
	    // Go type: time
	    lastSeen?: any;
	    addresses?: string[];
	    agents: HostAgent[];
	    on?: string;
	
	    static createFrom(source: any = {}) {
	        return new Host(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.hostname = source["hostname"];
	        this.kind = source["kind"];
	        this.os = source["os"];
	        this.arch = source["arch"];
	        this.parent = source["parent"];
	        this.state = source["state"];
	        this.lastSeen = this.convertValues(source["lastSeen"], null);
	        this.addresses = source["addresses"];
	        this.agents = this.convertValues(source["agents"], HostAgent);
	        this.on = source["on"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class HiveTopology {
	    hosts: Host[];
	    services: backend.HAService[];
	
	    static createFrom(source: any = {}) {
	        return new HiveTopology(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.hosts = this.convertValues(source["hosts"], Host);
	        this.services = this.convertValues(source["services"], backend.HAService);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class HiveWorker {
	    name: string;
	    kind: string;
	    host: string;
	    state: string;
	    up: boolean;
	    via?: string;
	    abilities?: HostAbility[];
	
	    static createFrom(source: any = {}) {
	        return new HiveWorker(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.kind = source["kind"];
	        this.host = source["host"];
	        this.state = source["state"];
	        this.up = source["up"];
	        this.via = source["via"];
	        this.abilities = this.convertValues(source["abilities"], HostAbility);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	
	
	export class HostDisk {
	    mount: string;
	    total: number;
	    used: number;
	
	    static createFrom(source: any = {}) {
	        return new HostDisk(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.mount = source["mount"];
	        this.total = source["total"];
	        this.used = source["used"];
	    }
	}
	export class HostExecResult {
	    exit: number;
	    output: string;
	    truncated?: boolean;
	    ms: number;
	
	    static createFrom(source: any = {}) {
	        return new HostExecResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.exit = source["exit"];
	        this.output = source["output"];
	        this.truncated = source["truncated"];
	        this.ms = source["ms"];
	    }
	}
	export class HostMemory {
	    total: number;
	    used: number;
	
	    static createFrom(source: any = {}) {
	        return new HostMemory(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.total = source["total"];
	        this.used = source["used"];
	    }
	}
	export class HostInfo {
	    name: string;
	    host: string;
	    os: string;
	    arch: string;
	    kernel?: string;
	    uptimeSeconds: number;
	    cpus: number;
	    load: number[];
	    memory: HostMemory;
	    disks: HostDisk[];
	    version?: string;
	    control: boolean;
	    claude?: CCActivity;
	    cliActivity?: Record<string, CLIActivity>;
	
	    static createFrom(source: any = {}) {
	        return new HostInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.host = source["host"];
	        this.os = source["os"];
	        this.arch = source["arch"];
	        this.kernel = source["kernel"];
	        this.uptimeSeconds = source["uptimeSeconds"];
	        this.cpus = source["cpus"];
	        this.load = source["load"];
	        this.memory = this.convertValues(source["memory"], HostMemory);
	        this.disks = this.convertValues(source["disks"], HostDisk);
	        this.version = source["version"];
	        this.control = source["control"];
	        this.claude = this.convertValues(source["claude"], CCActivity);
	        this.cliActivity = this.convertValues(source["cliActivity"], CLIActivity, true);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class HostService {
	    name: string;
	    state: string;
	    about?: string;
	    pid?: number;
	    lastExit?: number;
	
	    static createFrom(source: any = {}) {
	        return new HostService(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.state = source["state"];
	        this.about = source["about"];
	        this.pid = source["pid"];
	        this.lastExit = source["lastExit"];
	    }
	}
	export class IntegrationToken {
	    id: string;
	    name: string;
	    scope: string;
	    // Go type: time
	    created_at: any;
	    // Go type: time
	    last_used: any;
	
	    static createFrom(source: any = {}) {
	        return new IntegrationToken(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.scope = source["scope"];
	        this.created_at = this.convertValues(source["created_at"], null);
	        this.last_used = this.convertValues(source["last_used"], null);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class LanMember {
	    name: string;
	    link: string;
	
	    static createFrom(source: any = {}) {
	        return new LanMember(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.link = source["link"];
	    }
	}
	export class LanRoster {
	    queen: string;
	    term: number;
	    key: string;
	    members: LanMember[];
	    devices?: Device[];
	
	    static createFrom(source: any = {}) {
	        return new LanRoster(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.queen = source["queen"];
	        this.term = source["term"];
	        this.key = source["key"];
	        this.members = this.convertValues(source["members"], LanMember);
	        this.devices = this.convertValues(source["devices"], Device);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class LinkedAgent {
	    name: string;
	    host: string;
	    os: string;
	    arch: string;
	    kind?: string;
	    parent?: string;
	    version: string;
	    clis: string[];
	    agents: any[];
	    // Go type: time
	    connected: any;
	    // Go type: time
	    lastSeen: any;
	    machine: boolean;
	    role: string;
	    activity?: CCActivity;
	    cliActivity?: Record<string, CLIActivity>;
	    abilities?: HostAbility[];
	
	    static createFrom(source: any = {}) {
	        return new LinkedAgent(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.host = source["host"];
	        this.os = source["os"];
	        this.arch = source["arch"];
	        this.kind = source["kind"];
	        this.parent = source["parent"];
	        this.version = source["version"];
	        this.clis = source["clis"];
	        this.agents = source["agents"];
	        this.connected = this.convertValues(source["connected"], null);
	        this.lastSeen = this.convertValues(source["lastSeen"], null);
	        this.machine = source["machine"];
	        this.role = source["role"];
	        this.activity = this.convertValues(source["activity"], CCActivity);
	        this.cliActivity = this.convertValues(source["cliActivity"], CLIActivity, true);
	        this.abilities = this.convertValues(source["abilities"], HostAbility);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class LinkedSuperLeo {
	    name: string;
	    url: string;
	    clis: string[];
	    reachable: boolean;
	
	    static createFrom(source: any = {}) {
	        return new LinkedSuperLeo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.url = source["url"];
	        this.clis = source["clis"];
	        this.reachable = source["reachable"];
	    }
	}
	export class LocalHive {
	    available: boolean;
	    enabled: boolean;
	    min_workers: number;
	    max_workers: number;
	    running: number;
	    live: number;
	    note?: string;
	
	    static createFrom(source: any = {}) {
	        return new LocalHive(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.available = source["available"];
	        this.enabled = source["enabled"];
	        this.min_workers = source["min_workers"];
	        this.max_workers = source["max_workers"];
	        this.running = source["running"];
	        this.live = source["live"];
	        this.note = source["note"];
	    }
	}
	export class LocalWorkerCandidate {
	    name: string;
	    about: string;
	    command: string[];
	    added: boolean;
	
	    static createFrom(source: any = {}) {
	        return new LocalWorkerCandidate(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.about = source["about"];
	        this.command = source["command"];
	        this.added = source["added"];
	    }
	}
	export class MacAbilities {
	    abilities: HostAbility[];
	    clis: number;
	
	    static createFrom(source: any = {}) {
	        return new MacAbilities(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.abilities = this.convertValues(source["abilities"], HostAbility);
	        this.clis = source["clis"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class ModelCheck {
	    ok: boolean;
	    models: string[];
	    error?: string;
	
	    static createFrom(source: any = {}) {
	        return new ModelCheck(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.ok = source["ok"];
	        this.models = source["models"];
	        this.error = source["error"];
	    }
	}
	export class NewIntegrationToken {
	    id: string;
	    name: string;
	    scope: string;
	    // Go type: time
	    created_at: any;
	    // Go type: time
	    last_used: any;
	    token: string;
	
	    static createFrom(source: any = {}) {
	        return new NewIntegrationToken(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.scope = source["scope"];
	        this.created_at = this.convertValues(source["created_at"], null);
	        this.last_used = this.convertValues(source["last_used"], null);
	        this.token = source["token"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class OldNodeInfo {
	    present: boolean;
	    running: boolean;
	    retired: boolean;
	    name?: string;
	    hive?: string;
	    core?: string;
	    home?: string;
	
	    static createFrom(source: any = {}) {
	        return new OldNodeInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.present = source["present"];
	        this.running = source["running"];
	        this.retired = source["retired"];
	        this.name = source["name"];
	        this.hive = source["hive"];
	        this.core = source["core"];
	        this.home = source["home"];
	    }
	}
	export class PairCode {
	    code: string;
	    // Go type: time
	    expires_at: any;
	    link?: string;
	
	    static createFrom(source: any = {}) {
	        return new PairCode(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.code = source["code"];
	        this.expires_at = this.convertValues(source["expires_at"], null);
	        this.link = source["link"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class PairedDevice {
	    id: string;
	    name: string;
	    // Go type: time
	    created_at: any;
	    // Go type: time
	    last_seen: any;
	
	    static createFrom(source: any = {}) {
	        return new PairedDevice(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.created_at = this.convertValues(source["created_at"], null);
	        this.last_seen = this.convertValues(source["last_seen"], null);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class PhoneLinkInfo {
	    urls: string[];
	    fp?: string;
	    relayed: boolean;
	    relay?: string;
	    relays?: string[];
	    running?: boolean;
	    relay_env?: string;
	
	    static createFrom(source: any = {}) {
	        return new PhoneLinkInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.urls = source["urls"];
	        this.fp = source["fp"];
	        this.relayed = source["relayed"];
	        this.relay = source["relay"];
	        this.relays = source["relays"];
	        this.running = source["running"];
	        this.relay_env = source["relay_env"];
	    }
	}
	export class PhoneProxyView {
	    mode: string;
	    url: string;
	
	    static createFrom(source: any = {}) {
	        return new PhoneProxyView(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.mode = source["mode"];
	        this.url = source["url"];
	    }
	}
	export class PhoneRemoteAgent {
	    name: string;
	    about?: string;
	    hosts: string[];
	
	    static createFrom(source: any = {}) {
	        return new PhoneRemoteAgent(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.about = source["about"];
	        this.hosts = source["hosts"];
	    }
	}
	export class PhoneRemoteAgents {
	    enabled: boolean;
	    agents: PhoneRemoteAgent[];
	
	    static createFrom(source: any = {}) {
	        return new PhoneRemoteAgents(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.enabled = source["enabled"];
	        this.agents = this.convertValues(source["agents"], PhoneRemoteAgent);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class PhoneSettingsView {
	    queen_name: string;
	    queen_aliases: string[];
	    workspace_dir: string;
	    proxy: PhoneProxyView;
	    max_rounds: number;
	    turn_max_tokens: number;
	    long_task_max_tokens: number;
	    pii_redaction: boolean;
	    disable_ptc: boolean;
	    llm_base_url: string;
	    llm_model: string;
	    memory_backend: string;
	    shared_memory_endpoint: string;
	    shared_memory_namespace: string;
	    embed_base_url: string;
	    embed_model: string;
	    disable_tool_approval: boolean;
	    remote_agents: PhoneRemoteAgents;
	    hive_role: string;
	    phone_relay: string;
	    phone_urls: string[];
	    features: Record<string, boolean>;
	    secrets: Record<string, boolean>;
	
	    static createFrom(source: any = {}) {
	        return new PhoneSettingsView(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.queen_name = source["queen_name"];
	        this.queen_aliases = source["queen_aliases"];
	        this.workspace_dir = source["workspace_dir"];
	        this.proxy = this.convertValues(source["proxy"], PhoneProxyView);
	        this.max_rounds = source["max_rounds"];
	        this.turn_max_tokens = source["turn_max_tokens"];
	        this.long_task_max_tokens = source["long_task_max_tokens"];
	        this.pii_redaction = source["pii_redaction"];
	        this.disable_ptc = source["disable_ptc"];
	        this.llm_base_url = source["llm_base_url"];
	        this.llm_model = source["llm_model"];
	        this.memory_backend = source["memory_backend"];
	        this.shared_memory_endpoint = source["shared_memory_endpoint"];
	        this.shared_memory_namespace = source["shared_memory_namespace"];
	        this.embed_base_url = source["embed_base_url"];
	        this.embed_model = source["embed_model"];
	        this.disable_tool_approval = source["disable_tool_approval"];
	        this.remote_agents = this.convertValues(source["remote_agents"], PhoneRemoteAgents);
	        this.hive_role = source["hive_role"];
	        this.phone_relay = source["phone_relay"];
	        this.phone_urls = source["phone_urls"];
	        this.features = source["features"];
	        this.secrets = source["secrets"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class PostNotificationRequest {
	    title: string;
	    body: string;
	    source: string;
	    kind: string;
	    key?: string;
	    deeplink?: string;
	    time?: string;
	    actions?: backend.NoticeAction[];
	
	    static createFrom(source: any = {}) {
	        return new PostNotificationRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.title = source["title"];
	        this.body = source["body"];
	        this.source = source["source"];
	        this.kind = source["kind"];
	        this.key = source["key"];
	        this.deeplink = source["deeplink"];
	        this.time = source["time"];
	        this.actions = this.convertValues(source["actions"], backend.NoticeAction);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class PostedNotification {
	    ok: boolean;
	    id: string;
	    duplicate: boolean;
	
	    static createFrom(source: any = {}) {
	        return new PostedNotification(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.ok = source["ok"];
	        this.id = source["id"];
	        this.duplicate = source["duplicate"];
	    }
	}
	export class QueenEngineInfo {
	    id: string;
	    label: string;
	    where: string;
	    local: boolean;
	    version?: string;
	    state: string;
	    reason?: string;
	    enabled: boolean;
	
	    static createFrom(source: any = {}) {
	        return new QueenEngineInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.label = source["label"];
	        this.where = source["where"];
	        this.local = source["local"];
	        this.version = source["version"];
	        this.state = source["state"];
	        this.reason = source["reason"];
	        this.enabled = source["enabled"];
	    }
	}
	export class QueenEngineListing {
	    engines: QueenEngineInfo[];
	    now: string;
	    public_url: string;
	
	    static createFrom(source: any = {}) {
	        return new QueenEngineListing(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.engines = this.convertValues(source["engines"], QueenEngineInfo);
	        this.now = source["now"];
	        this.public_url = source["public_url"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class QueenKit {
	    systemPrompt: string;
	    servers: Record<string, any>;
	    allowed?: string[];
	    env?: Record<string, string>;
	    args?: string[];
	    required?: string[];
	
	    static createFrom(source: any = {}) {
	        return new QueenKit(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.systemPrompt = source["systemPrompt"];
	        this.servers = source["servers"];
	        this.allowed = source["allowed"];
	        this.env = source["env"];
	        this.args = source["args"];
	        this.required = source["required"];
	    }
	}
	export class QueenRunRequest {
	    agent: string;
	    prompt: string;
	    cwd?: string;
	    model?: string;
	    ask: boolean;
	    session?: string;
	    kit: QueenKit;
	
	    static createFrom(source: any = {}) {
	        return new QueenRunRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.agent = source["agent"];
	        this.prompt = source["prompt"];
	        this.cwd = source["cwd"];
	        this.model = source["model"];
	        this.ask = source["ask"];
	        this.session = source["session"];
	        this.kit = this.convertValues(source["kit"], QueenKit);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class RelayAgent {
	    name: string;
	    host: string;
	    agents: any[];
	    cliActivity: Record<string, CLIActivity>;
	
	    static createFrom(source: any = {}) {
	        return new RelayAgent(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.host = source["host"];
	        this.agents = source["agents"];
	        this.cliActivity = this.convertValues(source["cliActivity"], CLIActivity, true);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class RemoteAgentStatus {
	    name: string;
	    about: string;
	    local: boolean;
	    hosts?: string[];
	    reachable: boolean;
	    where?: string;
	    detail?: string;
	    ms: number;
	
	    static createFrom(source: any = {}) {
	        return new RemoteAgentStatus(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.about = source["about"];
	        this.local = source["local"];
	        this.hosts = source["hosts"];
	        this.reachable = source["reachable"];
	        this.where = source["where"];
	        this.detail = source["detail"];
	        this.ms = source["ms"];
	    }
	}
	export class SSHDetectedCLI {
	    id: string;
	    label: string;
	    path: string;
	    version?: string;
	    signedIn?: boolean;
	    enabled?: boolean;
	
	    static createFrom(source: any = {}) {
	        return new SSHDetectedCLI(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.label = source["label"];
	        this.path = source["path"];
	        this.version = source["version"];
	        this.signedIn = source["signedIn"];
	        this.enabled = source["enabled"];
	    }
	}
	export class SSHInstallRequest {
	    host: string;
	    name: string;
	    enabledClis: string[];
	    roots: string[];
	    coreUrl: string;
	
	    static createFrom(source: any = {}) {
	        return new SSHInstallRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.host = source["host"];
	        this.name = source["name"];
	        this.enabledClis = source["enabledClis"];
	        this.roots = source["roots"];
	        this.coreUrl = source["coreUrl"];
	    }
	}
	export class SSHInstallResult {
	    name: string;
	    host: string;
	    connected: boolean;
	    clis: string[];
	    steps: string[];
	
	    static createFrom(source: any = {}) {
	        return new SSHInstallResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.host = source["host"];
	        this.connected = source["connected"];
	        this.clis = source["clis"];
	        this.steps = source["steps"];
	    }
	}
	export class SSHMachineProbe {
	    host: string;
	    hostName: string;
	    suggestedName: string;
	    os: string;
	    arch: string;
	    canDirectCopy: boolean;
	    hasSuperLeo: boolean;
	    alreadyJoined: boolean;
	    clis: SSHDetectedCLI[];
	    suggestedCore: string;
	    suggestedRoots: string[];
	
	    static createFrom(source: any = {}) {
	        return new SSHMachineProbe(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.host = source["host"];
	        this.hostName = source["hostName"];
	        this.suggestedName = source["suggestedName"];
	        this.os = source["os"];
	        this.arch = source["arch"];
	        this.canDirectCopy = source["canDirectCopy"];
	        this.hasSuperLeo = source["hasSuperLeo"];
	        this.alreadyJoined = source["alreadyJoined"];
	        this.clis = this.convertValues(source["clis"], SSHDetectedCLI);
	        this.suggestedCore = source["suggestedCore"];
	        this.suggestedRoots = source["suggestedRoots"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class SessionLog {
	    cli: string;
	    session: string;
	    cwd?: string;
	    events: CLIRunEvent[];
	    truncated?: boolean;
	
	    static createFrom(source: any = {}) {
	        return new SessionLog(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.cli = source["cli"];
	        this.session = source["session"];
	        this.cwd = source["cwd"];
	        this.events = this.convertValues(source["events"], CLIRunEvent);
	        this.truncated = source["truncated"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class TermSession {
	    id: string;
	    cwd: string;
	    title: string;
	    shell: string;
	    cols: number;
	    rows: number;
	    alive: boolean;
	    exitCode?: number;
	    // Go type: time
	    startedAt: any;
	
	    static createFrom(source: any = {}) {
	        return new TermSession(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.cwd = source["cwd"];
	        this.title = source["title"];
	        this.shell = source["shell"];
	        this.cols = source["cols"];
	        this.rows = source["rows"];
	        this.alive = source["alive"];
	        this.exitCode = source["exitCode"];
	        this.startedAt = this.convertValues(source["startedAt"], null);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class UpcomingItem {
	    kind: string;
	    id: string;
	    what: string;
	    when?: string;
	    // Go type: time
	    next?: any;
	    enabled: boolean;
	    running: boolean;
	    // Go type: time
	    lastRun?: any;
	    bee?: string;
	    waitingFor?: string;
	    schedule?: string;
	
	    static createFrom(source: any = {}) {
	        return new UpcomingItem(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.kind = source["kind"];
	        this.id = source["id"];
	        this.what = source["what"];
	        this.when = source["when"];
	        this.next = this.convertValues(source["next"], null);
	        this.enabled = source["enabled"];
	        this.running = source["running"];
	        this.lastRun = this.convertValues(source["lastRun"], null);
	        this.bee = source["bee"];
	        this.waitingFor = source["waitingFor"];
	        this.schedule = source["schedule"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class WakeMark {
	    agent: string;
	    kind: string;
	    reason?: string;
	    // Go type: time
	    started: any;
	    // Go type: time
	    ended?: any;
	    toolCalls: number;
	    error?: string;
	    notified: number;
	
	    static createFrom(source: any = {}) {
	        return new WakeMark(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.agent = source["agent"];
	        this.kind = source["kind"];
	        this.reason = source["reason"];
	        this.started = this.convertValues(source["started"], null);
	        this.ended = this.convertValues(source["ended"], null);
	        this.toolCalls = source["toolCalls"];
	        this.error = source["error"];
	        this.notified = source["notified"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class WorkspaceSnapshot {
	    cwd: string;
	    homeRel?: string;
	    isGit: boolean;
	    repoRoot?: string;
	    repoName?: string;
	    remoteUrl?: string;
	    branch?: string;
	    headSha?: string;
	    statusShort?: string;
	    dirtyFiles?: number;
	    patch?: string;
	    patchTruncated?: boolean;
	    untracked?: HandoffFile[];
	
	    static createFrom(source: any = {}) {
	        return new WorkspaceSnapshot(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.cwd = source["cwd"];
	        this.homeRel = source["homeRel"];
	        this.isGit = source["isGit"];
	        this.repoRoot = source["repoRoot"];
	        this.repoName = source["repoName"];
	        this.remoteUrl = source["remoteUrl"];
	        this.branch = source["branch"];
	        this.headSha = source["headSha"];
	        this.statusShort = source["statusShort"];
	        this.dirtyFiles = source["dirtyFiles"];
	        this.patch = source["patch"];
	        this.patchTruncated = source["patchTruncated"];
	        this.untracked = this.convertValues(source["untracked"], HandoffFile);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}

}

export namespace backend {
	
	export class APNsSettings {
	    key_path?: string;
	    key_id?: string;
	    team_id?: string;
	    topic?: string;
	    env?: string;
	
	    static createFrom(source: any = {}) {
	        return new APNsSettings(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.key_path = source["key_path"];
	        this.key_id = source["key_id"];
	        this.team_id = source["team_id"];
	        this.topic = source["topic"];
	        this.env = source["env"];
	    }
	}
	export class AgentLinkSettings {
	    relay_only?: string[];
	
	    static createFrom(source: any = {}) {
	        return new AgentLinkSettings(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.relay_only = source["relay_only"];
	    }
	}
	export class RuleScope {
	    path_prefix?: string;
	    path?: string;
	    command_prefix?: string;
	    command?: string;
	    machine?: string;
	    agent?: string;
	
	    static createFrom(source: any = {}) {
	        return new RuleScope(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.path_prefix = source["path_prefix"];
	        this.path = source["path"];
	        this.command_prefix = source["command_prefix"];
	        this.command = source["command"];
	        this.machine = source["machine"];
	        this.agent = source["agent"];
	    }
	}
	export class ApprovalRule {
	    id: string;
	    // Go type: time
	    created_at: any;
	    tool: string;
	    scope: RuleScope;
	    decision: string;
	    note?: string;
	    created_from_approval_id?: string;
	    label: string;
	
	    static createFrom(source: any = {}) {
	        return new ApprovalRule(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.created_at = this.convertValues(source["created_at"], null);
	        this.tool = source["tool"];
	        this.scope = this.convertValues(source["scope"], RuleScope);
	        this.decision = source["decision"];
	        this.note = source["note"];
	        this.created_from_approval_id = source["created_from_approval_id"];
	        this.label = source["label"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class BridgeStatus {
	    connected: boolean;
	    browser?: string;
	    version?: string;
	    code: string;
	    dir: string;
	    cdpUrl: string;
	
	    static createFrom(source: any = {}) {
	        return new BridgeStatus(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.connected = source["connected"];
	        this.browser = source["browser"];
	        this.version = source["version"];
	        this.code = source["code"];
	        this.dir = source["dir"];
	        this.cdpUrl = source["cdpUrl"];
	    }
	}
	export class BrowserQueueStatus {
	    holder?: string;
	    // Go type: time
	    holderSince?: any;
	    waiting?: string[];
	
	    static createFrom(source: any = {}) {
	        return new BrowserQueueStatus(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.holder = source["holder"];
	        this.holderSince = this.convertValues(source["holderSince"], null);
	        this.waiting = source["waiting"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class BrowserStatus {
	    enabled: boolean;
	    ready: boolean;
	    version: string;
	    mode: string;
	    streamUrl: string;
	    connected: boolean;
	    error?: string;
	    queue?: BrowserQueueStatus;
	    bridge?: BridgeStatus;
	
	    static createFrom(source: any = {}) {
	        return new BrowserStatus(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.enabled = source["enabled"];
	        this.ready = source["ready"];
	        this.version = source["version"];
	        this.mode = source["mode"];
	        this.streamUrl = source["streamUrl"];
	        this.connected = source["connected"];
	        this.error = source["error"];
	        this.queue = this.convertValues(source["queue"], BrowserQueueStatus);
	        this.bridge = this.convertValues(source["bridge"], BridgeStatus);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class Channel {
	    id: string;
	    type: string;
	    name?: string;
	    enabled: boolean;
	    events: string[];
	    url?: string;
	    secret?: string;
	    inbound_token?: string;
	    reply_mode?: string;
	    bot_token?: string;
	    allowed_chats?: number[];
	    server?: string;
	    device_key?: string;
	
	    static createFrom(source: any = {}) {
	        return new Channel(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.type = source["type"];
	        this.name = source["name"];
	        this.enabled = source["enabled"];
	        this.events = source["events"];
	        this.url = source["url"];
	        this.secret = source["secret"];
	        this.inbound_token = source["inbound_token"];
	        this.reply_mode = source["reply_mode"];
	        this.bot_token = source["bot_token"];
	        this.allowed_chats = source["allowed_chats"];
	        this.server = source["server"];
	        this.device_key = source["device_key"];
	    }
	}
	export class ChannelInput {
	    id?: string;
	    type?: string;
	    name?: string;
	    enabled?: boolean;
	    events?: string[];
	    url?: string;
	    secret?: string;
	    reply_mode?: string;
	    bot_token?: string;
	    allowed_chats?: number[];
	    server?: string;
	    device_key?: string;
	
	    static createFrom(source: any = {}) {
	        return new ChannelInput(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.type = source["type"];
	        this.name = source["name"];
	        this.enabled = source["enabled"];
	        this.events = source["events"];
	        this.url = source["url"];
	        this.secret = source["secret"];
	        this.reply_mode = source["reply_mode"];
	        this.bot_token = source["bot_token"];
	        this.allowed_chats = source["allowed_chats"];
	        this.server = source["server"];
	        this.device_key = source["device_key"];
	    }
	}
	export class ChannelStatus {
	    last_ok_at?: string;
	    last_error_at?: string;
	    last_error?: string;
	    last_inbound_at?: string;
	    inbound_today: number;
	
	    static createFrom(source: any = {}) {
	        return new ChannelStatus(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.last_ok_at = source["last_ok_at"];
	        this.last_error_at = source["last_error_at"];
	        this.last_error = source["last_error"];
	        this.last_inbound_at = source["last_inbound_at"];
	        this.inbound_today = source["inbound_today"];
	    }
	}
	export class ChannelView {
	    id: string;
	    type: string;
	    name: string;
	    enabled: boolean;
	    events: string[];
	    two_way: boolean;
	    url?: string;
	    secret_set: boolean;
	    secret_mask?: string;
	    inbound_path?: string;
	    token_mask?: string;
	    reply_mode?: string;
	    bot_token_mask?: string;
	    allowed_chats?: number[];
	    server?: string;
	    device_key_mask?: string;
	    can_send: boolean;
	    status: ChannelStatus;
	    state?: string;
	    state_error?: string;
	
	    static createFrom(source: any = {}) {
	        return new ChannelView(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.type = source["type"];
	        this.name = source["name"];
	        this.enabled = source["enabled"];
	        this.events = source["events"];
	        this.two_way = source["two_way"];
	        this.url = source["url"];
	        this.secret_set = source["secret_set"];
	        this.secret_mask = source["secret_mask"];
	        this.inbound_path = source["inbound_path"];
	        this.token_mask = source["token_mask"];
	        this.reply_mode = source["reply_mode"];
	        this.bot_token_mask = source["bot_token_mask"];
	        this.allowed_chats = source["allowed_chats"];
	        this.server = source["server"];
	        this.device_key_mask = source["device_key_mask"];
	        this.can_send = source["can_send"];
	        this.status = this.convertValues(source["status"], ChannelStatus);
	        this.state = source["state"];
	        this.state_error = source["state_error"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class ChatSessionInfo {
	    id: string;
	    title: string;
	    turns: number;
	    updated_at: string;
	    last?: string;
	
	    static createFrom(source: any = {}) {
	        return new ChatSessionInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.title = source["title"];
	        this.turns = source["turns"];
	        this.updated_at = source["updated_at"];
	        this.last = source["last"];
	    }
	}
	export class ChatToolCall {
	    tool: string;
	    detail?: string;
	    output?: string;
	    failed?: boolean;
	
	    static createFrom(source: any = {}) {
	        return new ChatToolCall(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.tool = source["tool"];
	        this.detail = source["detail"];
	        this.output = source["output"];
	        this.failed = source["failed"];
	    }
	}
	export class ChatTurn {
	    role: string;
	    content: string;
	    emotion?: string;
	    kind?: string;
	    steps?: string[];
	    at?: string;
	    elapsed_ms?: number;
	    engine?: string;
	    cost_usd?: number;
	    stand_in_for?: string;
	    thinking?: string;
	    thinking_ms?: number;
	    tools?: ChatToolCall[];
	
	    static createFrom(source: any = {}) {
	        return new ChatTurn(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.role = source["role"];
	        this.content = source["content"];
	        this.emotion = source["emotion"];
	        this.kind = source["kind"];
	        this.steps = source["steps"];
	        this.at = source["at"];
	        this.elapsed_ms = source["elapsed_ms"];
	        this.engine = source["engine"];
	        this.cost_usd = source["cost_usd"];
	        this.stand_in_for = source["stand_in_for"];
	        this.thinking = source["thinking"];
	        this.thinking_ms = source["thinking_ms"];
	        this.tools = this.convertValues(source["tools"], ChatToolCall);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class CodingTool {
	    id: string;
	    name: string;
	    command: string;
	    model?: string;
	    preset?: string;
	    protocol?: string;
	
	    static createFrom(source: any = {}) {
	        return new CodingTool(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.command = source["command"];
	        this.model = source["model"];
	        this.preset = source["preset"];
	        this.protocol = source["protocol"];
	    }
	}
	export class Dashboard {
	    id: string;
	    name: string;
	    source: string;
	    prompt: string;
	    cron?: string;
	    // Go type: time
	    created_at: any;
	    // Go type: time
	    refreshed_at: any;
	    last_error?: string;
	    refreshing?: boolean;
	
	    static createFrom(source: any = {}) {
	        return new Dashboard(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.source = source["source"];
	        this.prompt = source["prompt"];
	        this.cron = source["cron"];
	        this.created_at = this.convertValues(source["created_at"], null);
	        this.refreshed_at = this.convertValues(source["refreshed_at"], null);
	        this.last_error = source["last_error"];
	        this.refreshing = source["refreshing"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class DesktopStatus {
	    enabled: boolean;
	    ready: boolean;
	    version: string;
	    accessibility?: string;
	    tools: number;
	    blocked: string[];
	    blockedIsDefault: boolean;
	    error?: string;
	
	    static createFrom(source: any = {}) {
	        return new DesktopStatus(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.enabled = source["enabled"];
	        this.ready = source["ready"];
	        this.version = source["version"];
	        this.accessibility = source["accessibility"];
	        this.tools = source["tools"];
	        this.blocked = source["blocked"];
	        this.blockedIsDefault = source["blockedIsDefault"];
	        this.error = source["error"];
	    }
	}
	export class DoctorCheck {
	    name: string;
	    status: string;
	    detail: string;
	    fix?: string;
	
	    static createFrom(source: any = {}) {
	        return new DoctorCheck(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.status = source["status"];
	        this.detail = source["detail"];
	        this.fix = source["fix"];
	    }
	}
	export class DoctorReport {
	    home: string;
	    healthy: boolean;
	    ok: number;
	    warn: number;
	    fail: number;
	    checks: DoctorCheck[];
	    error?: string;
	    at: string;
	
	    static createFrom(source: any = {}) {
	        return new DoctorReport(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.home = source["home"];
	        this.healthy = source["healthy"];
	        this.ok = source["ok"];
	        this.warn = source["warn"];
	        this.fail = source["fail"];
	        this.checks = this.convertValues(source["checks"], DoctorCheck);
	        this.error = source["error"];
	        this.at = source["at"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class ExternalAgentStatus {
	    name: string;
	    installed: boolean;
	    path?: string;
	    version?: string;
	    overridden: boolean;
	
	    static createFrom(source: any = {}) {
	        return new ExternalAgentStatus(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.installed = source["installed"];
	        this.path = source["path"];
	        this.version = source["version"];
	        this.overridden = source["overridden"];
	    }
	}
	export class ExternalAgents {
	    enabled: boolean;
	    roots?: string[];
	    unattended: boolean;
	    binaries?: Record<string, string>;
	    disabled?: string[];
	    models?: Record<string, string>;
	    timeout_seconds?: number;
	    custom?: CodingTool[];
	
	    static createFrom(source: any = {}) {
	        return new ExternalAgents(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.enabled = source["enabled"];
	        this.roots = source["roots"];
	        this.unattended = source["unattended"];
	        this.binaries = source["binaries"];
	        this.disabled = source["disabled"];
	        this.models = source["models"];
	        this.timeout_seconds = source["timeout_seconds"];
	        this.custom = this.convertValues(source["custom"], CodingTool);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class HAStandby {
	    host: string;
	    ready: boolean;
	
	    static createFrom(source: any = {}) {
	        return new HAStandby(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.host = source["host"];
	        this.ready = source["ready"];
	    }
	}
	export class HAService {
	    name: string;
	    provider: string;
	    vip?: string;
	    active?: string;
	    standbys: HAStandby[];
	    units: string[];
	    state: string;
	    addresses?: Record<string, string>;
	
	    static createFrom(source: any = {}) {
	        return new HAService(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.provider = source["provider"];
	        this.vip = source["vip"];
	        this.active = source["active"];
	        this.standbys = this.convertValues(source["standbys"], HAStandby);
	        this.units = source["units"];
	        this.state = source["state"];
	        this.addresses = source["addresses"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class HaifySource {
	    url?: string;
	    token?: string;
	    token_file?: string;
	
	    static createFrom(source: any = {}) {
	        return new HaifySource(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.url = source["url"];
	        this.token = source["token"];
	        this.token_file = source["token_file"];
	    }
	}
	export class HASettings {
	    haify?: HaifySource;
	
	    static createFrom(source: any = {}) {
	        return new HASettings(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.haify = this.convertValues(source["haify"], HaifySource);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	
	export class HiveAbility {
	    name: string;
	    about?: string;
	
	    static createFrom(source: any = {}) {
	        return new HiveAbility(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.about = source["about"];
	    }
	}
	export class HiveMember {
	    name: string;
	    role: string;
	    url: string;
	    version?: string;
	    // Go type: time
	    joined_at: any;
	    // Go type: time
	    last_seen: any;
	    // Go type: time
	    started_at: any;
	    engine?: string;
	    node?: string;
	    kind?: string;
	    host?: string;
	    mcp: string[];
	    clis?: string[];
	    mcp_tools?: Record<string, Array<string>>;
	    skills?: string[];
	    abilities?: HiveAbility[];
	    state: string;
	
	    static createFrom(source: any = {}) {
	        return new HiveMember(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.role = source["role"];
	        this.url = source["url"];
	        this.version = source["version"];
	        this.joined_at = this.convertValues(source["joined_at"], null);
	        this.last_seen = this.convertValues(source["last_seen"], null);
	        this.started_at = this.convertValues(source["started_at"], null);
	        this.engine = source["engine"];
	        this.node = source["node"];
	        this.kind = source["kind"];
	        this.host = source["host"];
	        this.mcp = source["mcp"];
	        this.clis = source["clis"];
	        this.mcp_tools = source["mcp_tools"];
	        this.skills = source["skills"];
	        this.abilities = this.convertValues(source["abilities"], HiveAbility);
	        this.state = source["state"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class QueenEngineEntry {
	    engine: string;
	    enabled: boolean;
	
	    static createFrom(source: any = {}) {
	        return new QueenEngineEntry(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.engine = source["engine"];
	        this.enabled = source["enabled"];
	    }
	}
	export class SpawnerSettings {
	    kind: string;
	    namespace?: string;
	    statefulset?: string;
	    max_workers?: number;
	    kubectl?: string;
	    min_workers?: number;
	    idle_minutes?: number;
	
	    static createFrom(source: any = {}) {
	        return new SpawnerSettings(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.kind = source["kind"];
	        this.namespace = source["namespace"];
	        this.statefulset = source["statefulset"];
	        this.max_workers = source["max_workers"];
	        this.kubectl = source["kubectl"];
	        this.min_workers = source["min_workers"];
	        this.idle_minutes = source["idle_minutes"];
	    }
	}
	export class HiveSettings {
	    role?: string;
	    name?: string;
	    join_url?: string;
	    join_token?: string;
	    advertise_url?: string;
	    peer_token?: string;
	    spawner?: SpawnerSettings;
	    interval_seconds?: number;
	    max_concurrent_orders?: number;
	    delegation?: string;
	    delegate_timeout_seconds?: number;
	    queen_engine?: string;
	    queen_fallback?: boolean;
	    queen_engines?: QueenEngineEntry[];
	    standalone?: boolean;
	    public_url?: string;
	
	    static createFrom(source: any = {}) {
	        return new HiveSettings(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.role = source["role"];
	        this.name = source["name"];
	        this.join_url = source["join_url"];
	        this.join_token = source["join_token"];
	        this.advertise_url = source["advertise_url"];
	        this.peer_token = source["peer_token"];
	        this.spawner = this.convertValues(source["spawner"], SpawnerSettings);
	        this.interval_seconds = source["interval_seconds"];
	        this.max_concurrent_orders = source["max_concurrent_orders"];
	        this.delegation = source["delegation"];
	        this.delegate_timeout_seconds = source["delegate_timeout_seconds"];
	        this.queen_engine = source["queen_engine"];
	        this.queen_fallback = source["queen_fallback"];
	        this.queen_engines = this.convertValues(source["queen_engines"], QueenEngineEntry);
	        this.standalone = source["standalone"];
	        this.public_url = source["public_url"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class KitItem {
	    name: string;
	    about?: string;
	    ok: boolean;
	    tools?: string[];
	    own: boolean;
	
	    static createFrom(source: any = {}) {
	        return new KitItem(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.about = source["about"];
	        this.ok = source["ok"];
	        this.tools = source["tools"];
	        this.own = source["own"];
	    }
	}
	export class LifeData {
	    schedules: any[];
	    reminders: any[];
	
	    static createFrom(source: any = {}) {
	        return new LifeData(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.schedules = source["schedules"];
	        this.reminders = source["reminders"];
	    }
	}
	export class LogLine {
	    at: string;
	    kind: string;
	    text: string;
	
	    static createFrom(source: any = {}) {
	        return new LogLine(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.at = source["at"];
	        this.kind = source["kind"];
	        this.text = source["text"];
	    }
	}
	export class MCPCallResult {
	    ok: boolean;
	    text: string;
	    structured: any;
	    error?: string;
	    code?: string;
	
	    static createFrom(source: any = {}) {
	        return new MCPCallResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.ok = source["ok"];
	        this.text = source["text"];
	        this.structured = source["structured"];
	        this.error = source["error"];
	        this.code = source["code"];
	    }
	}
	export class NoticeAction {
	    label: string;
	    say: string;
	
	    static createFrom(source: any = {}) {
	        return new NoticeAction(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.label = source["label"];
	        this.say = source["say"];
	    }
	}
	export class NoticeReply {
	    agent: string;
	    session: string;
	
	    static createFrom(source: any = {}) {
	        return new NoticeReply(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.agent = source["agent"];
	        this.session = source["session"];
	    }
	}
	export class Notification {
	    id: string;
	    level: string;
	    title?: string;
	    message: string;
	    source?: string;
	    session?: string;
	    at: string;
	    read: boolean;
	    kind?: string;
	    deeplink?: string;
	    actions?: NoticeAction[];
	    reply?: NoticeReply;
	
	    static createFrom(source: any = {}) {
	        return new Notification(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.level = source["level"];
	        this.title = source["title"];
	        this.message = source["message"];
	        this.source = source["source"];
	        this.session = source["session"];
	        this.at = source["at"];
	        this.read = source["read"];
	        this.kind = source["kind"];
	        this.deeplink = source["deeplink"];
	        this.actions = this.convertValues(source["actions"], NoticeAction);
	        this.reply = this.convertValues(source["reply"], NoticeReply);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class PreviewMessage {
	    role: string;
	    content: string;
	
	    static createFrom(source: any = {}) {
	        return new PreviewMessage(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.role = source["role"];
	        this.content = source["content"];
	    }
	}
	export class PromptPreview {
	    sessionId: string;
	    taskId: string;
	    model: string;
	    systemPrompt: string;
	    messages: PreviewMessage[];
	    tools: string[];
	    estimatedTokens: number;
	    constraintsDeclared: boolean;
	    constraintExtractionSkipped: boolean;
	    forbidTools: boolean;
	    deliverables: string[];
	    error?: string;
	
	    static createFrom(source: any = {}) {
	        return new PromptPreview(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.sessionId = source["sessionId"];
	        this.taskId = source["taskId"];
	        this.model = source["model"];
	        this.systemPrompt = source["systemPrompt"];
	        this.messages = this.convertValues(source["messages"], PreviewMessage);
	        this.tools = source["tools"];
	        this.estimatedTokens = source["estimatedTokens"];
	        this.constraintsDeclared = source["constraintsDeclared"];
	        this.constraintExtractionSkipped = source["constraintExtractionSkipped"];
	        this.forbidTools = source["forbidTools"];
	        this.deliverables = source["deliverables"];
	        this.error = source["error"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class ProxySettings {
	    mode?: string;
	    url?: string;
	
	    static createFrom(source: any = {}) {
	        return new ProxySettings(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.mode = source["mode"];
	        this.url = source["url"];
	    }
	}
	export class ProxyState {
	    mode: string;
	    using: string;
	    system?: string;
	    error?: string;
	
	    static createFrom(source: any = {}) {
	        return new ProxyState(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.mode = source["mode"];
	        this.using = source["using"];
	        this.system = source["system"];
	        this.error = source["error"];
	    }
	}
	export class PulseBin {
	    sec: number;
	    tokens: number;
	    cached: number;
	    calls: number;
	    rounds: number;
	    reads: number;
	    writes: number;
	    shells: number;
	    fails: number;
	    mcp: number;
	    memory: number;
	    think: number;
	    cpu: number;
	    heap: number;
	
	    static createFrom(source: any = {}) {
	        return new PulseBin(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.sec = source["sec"];
	        this.tokens = source["tokens"];
	        this.cached = source["cached"];
	        this.calls = source["calls"];
	        this.rounds = source["rounds"];
	        this.reads = source["reads"];
	        this.writes = source["writes"];
	        this.shells = source["shells"];
	        this.fails = source["fails"];
	        this.mcp = source["mcp"];
	        this.memory = source["memory"];
	        this.think = source["think"];
	        this.cpu = source["cpu"];
	        this.heap = source["heap"];
	    }
	}
	export class PulseEvent {
	    seq: number;
	    at: string;
	    kind: string;
	    name: string;
	    text: string;
	    n?: number;
	    ms?: number;
	    bad?: boolean;
	    inner?: boolean;
	
	    static createFrom(source: any = {}) {
	        return new PulseEvent(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.seq = source["seq"];
	        this.at = source["at"];
	        this.kind = source["kind"];
	        this.name = source["name"];
	        this.text = source["text"];
	        this.n = source["n"];
	        this.ms = source["ms"];
	        this.bad = source["bad"];
	        this.inner = source["inner"];
	    }
	}
	export class PulseRun {
	    runId: string;
	    model: string;
	    round: number;
	    session?: string;
	    doing: string;
	    since: string;
	    seen: string;
	    think?: string;
	
	    static createFrom(source: any = {}) {
	        return new PulseRun(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.runId = source["runId"];
	        this.model = source["model"];
	        this.round = source["round"];
	        this.session = source["session"];
	        this.doing = source["doing"];
	        this.since = source["since"];
	        this.seen = source["seen"];
	        this.think = source["think"];
	    }
	}
	export class PulseTool {
	    name: string;
	    calls: number;
	    errors: number;
	    lastAt: string;
	
	    static createFrom(source: any = {}) {
	        return new PulseTool(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.calls = source["calls"];
	        this.errors = source["errors"];
	        this.lastAt = source["lastAt"];
	    }
	}
	export class PulseSnapshot {
	    now: string;
	    since: string;
	    live: boolean;
	    runs: PulseRun[];
	    bins: PulseBin[];
	    tools: PulseTool[];
	    events: PulseEvent[];
	    tokens: number;
	    cached: number;
	    rounds: number;
	    calls: number;
	    reads: number;
	    writes: number;
	    shells: number;
	    fails: number;
	    mcp: number;
	    memory: number;
	    errors: number;
	    peak: number;
	    peakThink: number;
	    heap: number;
	    heapLow: number;
	    heapHigh: number;
	    cpu: number;
	    goroutines: number;
	
	    static createFrom(source: any = {}) {
	        return new PulseSnapshot(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.now = source["now"];
	        this.since = source["since"];
	        this.live = source["live"];
	        this.runs = this.convertValues(source["runs"], PulseRun);
	        this.bins = this.convertValues(source["bins"], PulseBin);
	        this.tools = this.convertValues(source["tools"], PulseTool);
	        this.events = this.convertValues(source["events"], PulseEvent);
	        this.tokens = source["tokens"];
	        this.cached = source["cached"];
	        this.rounds = source["rounds"];
	        this.calls = source["calls"];
	        this.reads = source["reads"];
	        this.writes = source["writes"];
	        this.shells = source["shells"];
	        this.fails = source["fails"];
	        this.mcp = source["mcp"];
	        this.memory = source["memory"];
	        this.errors = source["errors"];
	        this.peak = source["peak"];
	        this.peakThink = source["peakThink"];
	        this.heap = source["heap"];
	        this.heapLow = source["heapLow"];
	        this.heapHigh = source["heapHigh"];
	        this.cpu = source["cpu"];
	        this.goroutines = source["goroutines"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	
	export class RememberOption {
	    scope: string;
	    note?: string;
	
	    static createFrom(source: any = {}) {
	        return new RememberOption(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.scope = source["scope"];
	        this.note = source["note"];
	    }
	}
	export class RemoteAgent {
	    about?: string;
	    url?: string;
	    token?: string;
	    hosts: string[];
	    probe?: string;
	    user?: string;
	    dir?: string;
	    env?: Record<string, string>;
	    command: string[];
	
	    static createFrom(source: any = {}) {
	        return new RemoteAgent(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.about = source["about"];
	        this.url = source["url"];
	        this.token = source["token"];
	        this.hosts = source["hosts"];
	        this.probe = source["probe"];
	        this.user = source["user"];
	        this.dir = source["dir"];
	        this.env = source["env"];
	        this.command = source["command"];
	    }
	}
	export class RemoteAgents {
	    enabled: boolean;
	    agents?: Record<string, RemoteAgent>;
	    timeout_seconds?: number;
	
	    static createFrom(source: any = {}) {
	        return new RemoteAgents(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.enabled = source["enabled"];
	        this.agents = this.convertValues(source["agents"], RemoteAgent, true);
	        this.timeout_seconds = source["timeout_seconds"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class RemoteResult {
	    agent: string;
	    host: string;
	    text: string;
	    failed: boolean;
	    reason?: string;
	    ms: number;
	    task_id?: string;
	    usage?: domain.TokenUsage;
	    cancelled?: boolean;
	
	    static createFrom(source: any = {}) {
	        return new RemoteResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.agent = source["agent"];
	        this.host = source["host"];
	        this.text = source["text"];
	        this.failed = source["failed"];
	        this.reason = source["reason"];
	        this.ms = source["ms"];
	        this.task_id = source["task_id"];
	        this.usage = this.convertValues(source["usage"], domain.TokenUsage);
	        this.cancelled = source["cancelled"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class RoundStat {
	    segment: number;
	    round: number;
	    tokens: number;
	    cached: number;
	    tools: number;
	    text: number;
	    durMs: number;
	    compacted?: boolean;
	    lint?: string;
	    retried?: boolean;
	    failed?: boolean;
	
	    static createFrom(source: any = {}) {
	        return new RoundStat(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.segment = source["segment"];
	        this.round = source["round"];
	        this.tokens = source["tokens"];
	        this.cached = source["cached"];
	        this.tools = source["tools"];
	        this.text = source["text"];
	        this.durMs = source["durMs"];
	        this.compacted = source["compacted"];
	        this.lint = source["lint"];
	        this.retried = source["retried"];
	        this.failed = source["failed"];
	    }
	}
	
	export class SegmentStat {
	    index: number;
	    sessionId: string;
	    startedAt: string;
	    endedAt?: string;
	    stopReason?: string;
	    productive: boolean;
	    err?: string;
	    rounds: number;
	
	    static createFrom(source: any = {}) {
	        return new SegmentStat(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.index = source["index"];
	        this.sessionId = source["sessionId"];
	        this.startedAt = source["startedAt"];
	        this.endedAt = source["endedAt"];
	        this.stopReason = source["stopReason"];
	        this.productive = source["productive"];
	        this.err = source["err"];
	        this.rounds = source["rounds"];
	    }
	}
	export class Settings {
	    llm_base_url: string;
	    llm_key: string;
	    llm_model: string;
	    llm_context_tokens?: number;
	    llm_max_output_tokens?: number;
	    llm_reasoning_effort?: string;
	    embed_base_url: string;
	    embed_key: string;
	    embed_model: string;
	    tts_base_url: string;
	    tts_key: string;
	    tts_model: string;
	    tts_voice: string;
	    stt_base_url: string;
	    stt_key: string;
	    stt_model: string;
	    stt_api: string;
	    stt_prompt: string;
	    search_base_url: string;
	    search_key: string;
	    search_model: string;
	    search_native: string;
	    searxng_url: string;
	    disable_self_install: boolean;
	    disable_tool_approval: boolean;
	    tool_approval_decider_url?: string;
	    tool_approval_decider_threshold?: number;
	    workspace_dir: string;
	    max_rounds: number;
	    headless: boolean;
	    turn_max_tokens?: number;
	    long_task_max_tokens?: number;
	    disable_browser: boolean;
	    browser_mode?: string;
	    browser_last_mode?: string;
	    desktop_control?: boolean;
	    features_on?: string[];
	    features_off?: string[];
	    desktop_blocked_apps: string[];
	    start_at_login?: boolean;
	    desktop_keep_running?: boolean;
	    disable_ptc: boolean;
	    pii_redaction: boolean;
	    avatar_port: number;
	    proxy?: ProxySettings;
	    memory_backend: string;
	    shared_memory_endpoint: string;
	    shared_memory_token: string;
	    shared_memory_namespace: string;
	    webhook_url: string;
	    webhook_secret: string;
	    telegram_bot_token: string;
	    telegram_allowed_chats: number[];
	    quiet_hours: string;
	    channels: Channel[];
	    external_agents: ExternalAgents;
	    onboarded?: boolean;
	    hive: HiveSettings;
	    remote_agents: RemoteAgents;
	    action_mcp_servers?: string[];
	    apns: APNsSettings;
	    phone_relay?: string;
	    phone_urls?: string[];
	    queen_name?: string;
	    queen_aliases?: string[];
	    agent_link: AgentLinkSettings;
	    ha: HASettings;
	
	    static createFrom(source: any = {}) {
	        return new Settings(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.llm_base_url = source["llm_base_url"];
	        this.llm_key = source["llm_key"];
	        this.llm_model = source["llm_model"];
	        this.llm_context_tokens = source["llm_context_tokens"];
	        this.llm_max_output_tokens = source["llm_max_output_tokens"];
	        this.llm_reasoning_effort = source["llm_reasoning_effort"];
	        this.embed_base_url = source["embed_base_url"];
	        this.embed_key = source["embed_key"];
	        this.embed_model = source["embed_model"];
	        this.tts_base_url = source["tts_base_url"];
	        this.tts_key = source["tts_key"];
	        this.tts_model = source["tts_model"];
	        this.tts_voice = source["tts_voice"];
	        this.stt_base_url = source["stt_base_url"];
	        this.stt_key = source["stt_key"];
	        this.stt_model = source["stt_model"];
	        this.stt_api = source["stt_api"];
	        this.stt_prompt = source["stt_prompt"];
	        this.search_base_url = source["search_base_url"];
	        this.search_key = source["search_key"];
	        this.search_model = source["search_model"];
	        this.search_native = source["search_native"];
	        this.searxng_url = source["searxng_url"];
	        this.disable_self_install = source["disable_self_install"];
	        this.disable_tool_approval = source["disable_tool_approval"];
	        this.tool_approval_decider_url = source["tool_approval_decider_url"];
	        this.tool_approval_decider_threshold = source["tool_approval_decider_threshold"];
	        this.workspace_dir = source["workspace_dir"];
	        this.max_rounds = source["max_rounds"];
	        this.headless = source["headless"];
	        this.turn_max_tokens = source["turn_max_tokens"];
	        this.long_task_max_tokens = source["long_task_max_tokens"];
	        this.disable_browser = source["disable_browser"];
	        this.browser_mode = source["browser_mode"];
	        this.browser_last_mode = source["browser_last_mode"];
	        this.desktop_control = source["desktop_control"];
	        this.features_on = source["features_on"];
	        this.features_off = source["features_off"];
	        this.desktop_blocked_apps = source["desktop_blocked_apps"];
	        this.start_at_login = source["start_at_login"];
	        this.desktop_keep_running = source["desktop_keep_running"];
	        this.disable_ptc = source["disable_ptc"];
	        this.pii_redaction = source["pii_redaction"];
	        this.avatar_port = source["avatar_port"];
	        this.proxy = this.convertValues(source["proxy"], ProxySettings);
	        this.memory_backend = source["memory_backend"];
	        this.shared_memory_endpoint = source["shared_memory_endpoint"];
	        this.shared_memory_token = source["shared_memory_token"];
	        this.shared_memory_namespace = source["shared_memory_namespace"];
	        this.webhook_url = source["webhook_url"];
	        this.webhook_secret = source["webhook_secret"];
	        this.telegram_bot_token = source["telegram_bot_token"];
	        this.telegram_allowed_chats = source["telegram_allowed_chats"];
	        this.quiet_hours = source["quiet_hours"];
	        this.channels = this.convertValues(source["channels"], Channel);
	        this.external_agents = this.convertValues(source["external_agents"], ExternalAgents);
	        this.onboarded = source["onboarded"];
	        this.hive = this.convertValues(source["hive"], HiveSettings);
	        this.remote_agents = this.convertValues(source["remote_agents"], RemoteAgents);
	        this.action_mcp_servers = source["action_mcp_servers"];
	        this.apns = this.convertValues(source["apns"], APNsSettings);
	        this.phone_relay = source["phone_relay"];
	        this.phone_urls = source["phone_urls"];
	        this.queen_name = source["queen_name"];
	        this.queen_aliases = source["queen_aliases"];
	        this.agent_link = this.convertValues(source["agent_link"], AgentLinkSettings);
	        this.ha = this.convertValues(source["ha"], HASettings);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class SkillCandidate {
	    name: string;
	    description: string;
	    path: string;
	    installed: boolean;
	
	    static createFrom(source: any = {}) {
	        return new SkillCandidate(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.description = source["description"];
	        this.path = source["path"];
	        this.installed = source["installed"];
	    }
	}
	export class SkillInfo {
	    id: string;
	    name: string;
	    description: string;
	    when_to_use: string;
	    collection: string;
	
	    static createFrom(source: any = {}) {
	        return new SkillInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.description = source["description"];
	        this.when_to_use = source["when_to_use"];
	        this.collection = source["collection"];
	    }
	}
	
	export class TaskState {
	    taskId: string;
	    goal: string;
	    model: string;
	    startedAt: string;
	    endedAt?: string;
	    done: boolean;
	    running: boolean;
	    state?: string;
	    stop?: string;
	    final?: string;
	    resumes?: number;
	    resumedAt?: string;
	    interruptedAt?: string;
	    maxSegments: number;
	    segments: SegmentStat[];
	    rounds: RoundStat[];
	    plan: agent.PlanItem[];
	    toolCounts: Record<string, number>;
	    toolCalls: number;
	    toolErrors: number;
	    lints: Record<string, number>;
	    lintRetries: number;
	    lintBlocks: number;
	    compactions: number;
	    retries: number;
	    checkpoints: number;
	    errors: number;
	    totalTokens: number;
	    totalCached: number;
	    log: LogLine[];
	
	    static createFrom(source: any = {}) {
	        return new TaskState(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.taskId = source["taskId"];
	        this.goal = source["goal"];
	        this.model = source["model"];
	        this.startedAt = source["startedAt"];
	        this.endedAt = source["endedAt"];
	        this.done = source["done"];
	        this.running = source["running"];
	        this.state = source["state"];
	        this.stop = source["stop"];
	        this.final = source["final"];
	        this.resumes = source["resumes"];
	        this.resumedAt = source["resumedAt"];
	        this.interruptedAt = source["interruptedAt"];
	        this.maxSegments = source["maxSegments"];
	        this.segments = this.convertValues(source["segments"], SegmentStat);
	        this.rounds = this.convertValues(source["rounds"], RoundStat);
	        this.plan = this.convertValues(source["plan"], agent.PlanItem);
	        this.toolCounts = source["toolCounts"];
	        this.toolCalls = source["toolCalls"];
	        this.toolErrors = source["toolErrors"];
	        this.lints = source["lints"];
	        this.lintRetries = source["lintRetries"];
	        this.lintBlocks = source["lintBlocks"];
	        this.compactions = source["compactions"];
	        this.retries = source["retries"];
	        this.checkpoints = source["checkpoints"];
	        this.errors = source["errors"];
	        this.totalTokens = source["totalTokens"];
	        this.totalCached = source["totalCached"];
	        this.log = this.convertValues(source["log"], LogLine);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class TaskSummary {
	    taskId: string;
	    goal: string;
	    model: string;
	    startedAt: string;
	    endedAt?: string;
	    running: boolean;
	    done: boolean;
	    state?: string;
	    stop?: string;
	    resumes?: number;
	    resumedAt?: string;
	    interruptedAt?: string;
	    segments: number;
	    maxSegments: number;
	    segmentOpen: boolean;
	    rounds: number;
	    lastTokens: number;
	    lastTools: number;
	    totalTokens: number;
	    totalCached: number;
	    rejected: number;
	    errors: number;
	    planDone: number;
	    planTotal: number;
	    spark: number[];
	
	    static createFrom(source: any = {}) {
	        return new TaskSummary(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.taskId = source["taskId"];
	        this.goal = source["goal"];
	        this.model = source["model"];
	        this.startedAt = source["startedAt"];
	        this.endedAt = source["endedAt"];
	        this.running = source["running"];
	        this.done = source["done"];
	        this.state = source["state"];
	        this.stop = source["stop"];
	        this.resumes = source["resumes"];
	        this.resumedAt = source["resumedAt"];
	        this.interruptedAt = source["interruptedAt"];
	        this.segments = source["segments"];
	        this.maxSegments = source["maxSegments"];
	        this.segmentOpen = source["segmentOpen"];
	        this.rounds = source["rounds"];
	        this.lastTokens = source["lastTokens"];
	        this.lastTools = source["lastTools"];
	        this.totalTokens = source["totalTokens"];
	        this.totalCached = source["totalCached"];
	        this.rejected = source["rejected"];
	        this.errors = source["errors"];
	        this.planDone = source["planDone"];
	        this.planTotal = source["planTotal"];
	        this.spark = source["spark"];
	    }
	}
	export class ToolStat {
	    tool: string;
	    calls: number;
	    failures: number;
	    failureRate: number;
	    meanMs: number;
	    p50Ms: number;
	    p95Ms: number;
	    maxMs: number;
	    lastCalled: string;
	
	    static createFrom(source: any = {}) {
	        return new ToolStat(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.tool = source["tool"];
	        this.calls = source["calls"];
	        this.failures = source["failures"];
	        this.failureRate = source["failureRate"];
	        this.meanMs = source["meanMs"];
	        this.p50Ms = source["p50Ms"];
	        this.p95Ms = source["p95Ms"];
	        this.maxMs = source["maxMs"];
	        this.lastCalled = source["lastCalled"];
	    }
	}
	export class ToolStatsReport {
	    since: string;
	    files: number;
	    bytes: number;
	    truncated: boolean;
	    tools: ToolStat[];
	
	    static createFrom(source: any = {}) {
	        return new ToolStatsReport(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.since = source["since"];
	        this.files = source["files"];
	        this.bytes = source["bytes"];
	        this.truncated = source["truncated"];
	        this.tools = this.convertValues(source["tools"], ToolStat);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class WorkerKit {
	    worker: string;
	    mcp: KitItem[];
	    skills: KitItem[];
	
	    static createFrom(source: any = {}) {
	        return new WorkerKit(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.worker = source["worker"];
	        this.mcp = this.convertValues(source["mcp"], KitItem);
	        this.skills = this.convertValues(source["skills"], KitItem);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}

}

export namespace debate {
	
	export class Disagreement {
	    text: string;
	    who?: string;
	
	    static createFrom(source: any = {}) {
	        return new Disagreement(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.text = source["text"];
	        this.who = source["who"];
	    }
	}
	export class Conclusion {
	    verdict: string;
	    agreed: string[];
	    disagreements: Disagreement[];
	    nextSteps: string[];
	    raw: string;
	    judge: string;
	
	    static createFrom(source: any = {}) {
	        return new Conclusion(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.verdict = source["verdict"];
	        this.agreed = source["agreed"];
	        this.disagreements = this.convertValues(source["disagreements"], Disagreement);
	        this.nextSteps = source["nextSteps"];
	        this.raw = source["raw"];
	        this.judge = source["judge"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class Stance {
	    kind: string;
	    text: string;
	
	    static createFrom(source: any = {}) {
	        return new Stance(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.kind = source["kind"];
	        this.text = source["text"];
	    }
	}
	export class Step {
	    id: string;
	    phase: string;
	    round: number;
	    agent: string;
	    side: number;
	    run?: string;
	    state: string;
	    // Go type: time
	    started: any;
	    // Go type: time
	    ended?: any;
	    in: number;
	    out: number;
	    costUsd: number;
	    text?: string;
	    stances?: Stance[];
	    error?: string;
	    readOnly: boolean;
	
	    static createFrom(source: any = {}) {
	        return new Step(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.phase = source["phase"];
	        this.round = source["round"];
	        this.agent = source["agent"];
	        this.side = source["side"];
	        this.run = source["run"];
	        this.state = source["state"];
	        this.started = this.convertValues(source["started"], null);
	        this.ended = this.convertValues(source["ended"], null);
	        this.in = source["in"];
	        this.out = source["out"];
	        this.costUsd = source["costUsd"];
	        this.text = source["text"];
	        this.stances = this.convertValues(source["stances"], Stance);
	        this.error = source["error"];
	        this.readOnly = source["readOnly"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class Debate {
	    id: string;
	    topic: string;
	    cwd: string;
	    agents: string[];
	    models?: string[];
	    rounds: number;
	    judge: string;
	    judgeAgent: string;
	    state: string;
	    steps: Step[];
	    conclusion?: Conclusion;
	    reviews?: string[];
	    // Go type: time
	    started: any;
	    // Go type: time
	    ended?: any;
	    error?: string;
	
	    static createFrom(source: any = {}) {
	        return new Debate(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.topic = source["topic"];
	        this.cwd = source["cwd"];
	        this.agents = source["agents"];
	        this.models = source["models"];
	        this.rounds = source["rounds"];
	        this.judge = source["judge"];
	        this.judgeAgent = source["judgeAgent"];
	        this.state = source["state"];
	        this.steps = this.convertValues(source["steps"], Step);
	        this.conclusion = this.convertValues(source["conclusion"], Conclusion);
	        this.reviews = source["reviews"];
	        this.started = this.convertValues(source["started"], null);
	        this.ended = this.convertValues(source["ended"], null);
	        this.error = source["error"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class DiffStat {
	    files: number;
	    add: number;
	    del: number;
	    paths?: string[];
	
	    static createFrom(source: any = {}) {
	        return new DiffStat(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.files = source["files"];
	        this.add = source["add"];
	        this.del = source["del"];
	        this.paths = source["paths"];
	    }
	}
	
	export class ReviewFinding {
	    file?: string;
	    line?: number;
	    text: string;
	
	    static createFrom(source: any = {}) {
	        return new ReviewFinding(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.file = source["file"];
	        this.line = source["line"];
	        this.text = source["text"];
	    }
	}
	export class ReviewStep {
	    id: string;
	    kind: string;
	    cycle: number;
	    agent: string;
	    run?: string;
	    state: string;
	    // Go type: time
	    started: any;
	    // Go type: time
	    ended?: any;
	    in: number;
	    out: number;
	    costUsd: number;
	    text?: string;
	    verdict?: string;
	    findings?: ReviewFinding[];
	    diff?: DiffStat;
	    error?: string;
	
	    static createFrom(source: any = {}) {
	        return new ReviewStep(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.kind = source["kind"];
	        this.cycle = source["cycle"];
	        this.agent = source["agent"];
	        this.run = source["run"];
	        this.state = source["state"];
	        this.started = this.convertValues(source["started"], null);
	        this.ended = this.convertValues(source["ended"], null);
	        this.in = source["in"];
	        this.out = source["out"];
	        this.costUsd = source["costUsd"];
	        this.text = source["text"];
	        this.verdict = source["verdict"];
	        this.findings = this.convertValues(source["findings"], ReviewFinding);
	        this.diff = this.convertValues(source["diff"], DiffStat);
	        this.error = source["error"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class ImplementReview {
	    id: string;
	    cwd: string;
	    prompt: string;
	    implementer: string;
	    reviewer: string;
	    cycles: number;
	    debate?: string;
	    fromRun?: string;
	    base?: string;
	    baseHead?: string;
	    head?: string;
	    state: string;
	    steps: ReviewStep[];
	    // Go type: time
	    started: any;
	    // Go type: time
	    ended?: any;
	    error?: string;
	
	    static createFrom(source: any = {}) {
	        return new ImplementReview(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.cwd = source["cwd"];
	        this.prompt = source["prompt"];
	        this.implementer = source["implementer"];
	        this.reviewer = source["reviewer"];
	        this.cycles = source["cycles"];
	        this.debate = source["debate"];
	        this.fromRun = source["fromRun"];
	        this.base = source["base"];
	        this.baseHead = source["baseHead"];
	        this.head = source["head"];
	        this.state = source["state"];
	        this.steps = this.convertValues(source["steps"], ReviewStep);
	        this.started = this.convertValues(source["started"], null);
	        this.ended = this.convertValues(source["ended"], null);
	        this.error = source["error"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class ImplementReviewRequest {
	    cwd: string;
	    prompt: string;
	    implementer: string;
	    reviewer: string;
	    cycles: number;
	    debate: string;
	    fromRun: string;
	
	    static createFrom(source: any = {}) {
	        return new ImplementReviewRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.cwd = source["cwd"];
	        this.prompt = source["prompt"];
	        this.implementer = source["implementer"];
	        this.reviewer = source["reviewer"];
	        this.cycles = source["cycles"];
	        this.debate = source["debate"];
	        this.fromRun = source["fromRun"];
	    }
	}
	export class Request {
	    topic: string;
	    cwd: string;
	    agents: string[];
	    models: string[];
	    rounds: number;
	    judge: string;
	
	    static createFrom(source: any = {}) {
	        return new Request(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.topic = source["topic"];
	        this.cwd = source["cwd"];
	        this.agents = source["agents"];
	        this.models = source["models"];
	        this.rounds = source["rounds"];
	        this.judge = source["judge"];
	    }
	}
	
	
	

}

export namespace domain {
	
	export class TokenUsage {
	    prompt_tokens: number;
	    completion_tokens: number;
	    cached_prompt_tokens?: number;
	    cache_write_tokens?: number;
	    reasoning_tokens?: number;
	
	    static createFrom(source: any = {}) {
	        return new TokenUsage(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.prompt_tokens = source["prompt_tokens"];
	        this.completion_tokens = source["completion_tokens"];
	        this.cached_prompt_tokens = source["cached_prompt_tokens"];
	        this.cache_write_tokens = source["cache_write_tokens"];
	        this.reasoning_tokens = source["reasoning_tokens"];
	    }
	}

}

export namespace mcp {
	
	export class ToolSummary {
	    name: string;
	    description: string;
	    server_name: string;
	
	    static createFrom(source: any = {}) {
	        return new ToolSummary(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.description = source["description"];
	        this.server_name = source["server_name"];
	    }
	}
	export class ServerStatus {
	    name: string;
	    description: string;
	    command: string;
	    running: boolean;
	    tool_count: number;
	    tools?: ToolSummary[];
	
	    static createFrom(source: any = {}) {
	        return new ServerStatus(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.description = source["description"];
	        this.command = source["command"];
	        this.running = source["running"];
	        this.tool_count = source["tool_count"];
	        this.tools = this.convertValues(source["tools"], ToolSummary);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}

}

export namespace turnjournal {
	
	export class TraceEvent {
	    at: string;
	    ms: number;
	    name: string;
	    type?: string;
	    engine?: string;
	    tool?: string;
	    text?: string;
	
	    static createFrom(source: any = {}) {
	        return new TraceEvent(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.at = source["at"];
	        this.ms = source["ms"];
	        this.name = source["name"];
	        this.type = source["type"];
	        this.engine = source["engine"];
	        this.tool = source["tool"];
	        this.text = source["text"];
	    }
	}
	export class TurnTrace {
	    id: string;
	    session?: string;
	    message?: string;
	    started: string;
	    state: string;
	    ms: number;
	    firstWordsMs?: number;
	    quietMs?: number;
	    engines?: string[];
	    by?: string;
	    tools?: number;
	    chars?: number;
	    partial?: string;
	    costUsd?: number;
	    error?: string;
	    events?: TraceEvent[];
	
	    static createFrom(source: any = {}) {
	        return new TurnTrace(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.session = source["session"];
	        this.message = source["message"];
	        this.started = source["started"];
	        this.state = source["state"];
	        this.ms = source["ms"];
	        this.firstWordsMs = source["firstWordsMs"];
	        this.quietMs = source["quietMs"];
	        this.engines = source["engines"];
	        this.by = source["by"];
	        this.tools = source["tools"];
	        this.chars = source["chars"];
	        this.partial = source["partial"];
	        this.costUsd = source["costUsd"];
	        this.error = source["error"];
	        this.events = this.convertValues(source["events"], TraceEvent);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}

}

