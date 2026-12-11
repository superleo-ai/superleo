package debate

import (
	"regexp"
	"strconv"
	"strings"
)

var (
	stanceRe  = regexp.MustCompile(`(?i)^[\s>*_\x60#-]*(DISAGREE|AGREE|REVISED)\s*[*_\x60]*\s*[:：]\s*(.*)$`)
	sectionRe = regexp.MustCompile(`(?i)^\s{0,3}(?:#{1,6}\s*)?[*_]*\s*(?:\d+[.)]\s*)?(verdict|agreed|disagreements?|next steps?)\s*[*_]*\s*:?\s*[*_]*\s*$`)
	whoRe     = regexp.MustCompile(`(?i)\b(?:right|correct|winner)\s*[:：]\s*[*_\x60]*([A-Za-z0-9_.-]+)[*_\x60]*`)
	verdictRe = regexp.MustCompile(`(?im)^[\s>*_\x60#-]*VERDICT\s*[:：]\s*[*_\x60]*\s*(APPROVED?|CHANGES(?:[ _]REQUESTED)?|REJECT(?:ED)?)`)
	bulletRe  = regexp.MustCompile(`^\s*(?:[-*•]|\d+[.)])\s+(.*)$`)
	findingRe = regexp.MustCompile(`^([^\s:]+?)(?::(\d+)(?:\s*[-–]\s*\d+)?)?\s*(?:—|–|--|-|:)\s+(.+)$`)
)

// ParseStances reads the AGREE / DISAGREE / REVISED lines of a review.
func ParseStances(text string) []Stance {
	var out []Stance
	for _, line := range strings.Split(text, "\n") {
		m := stanceRe.FindStringSubmatch(line)
		if m == nil {
			continue
		}
		body := strings.TrimSpace(strings.Trim(m[2], "*_` "))
		if body == "" {
			continue
		}
		out = append(out, Stance{Kind: strings.ToLower(m[1]), Text: body})
	}
	return out
}

// BulletsOf extracts bulleted items (or paragraphs when no bullets appear) from lines.
func BulletsOf(body []string) []string {
	var items []string
	var para []string
	flush := func() {
		if len(para) > 0 {
			items = append(items, strings.Join(para, " "))
			para = nil
		}
	}
	sawBullet := false
	for _, l := range body {
		if b := bulletRe.FindStringSubmatch(l); b != nil {
			sawBullet = true
			flush()
			if t := strings.TrimSpace(b[1]); t != "" {
				items = append(items, t)
			}
			continue
		}
		if t := strings.TrimSpace(l); t == "" {
			if !sawBullet {
				flush()
			}
		} else if sawBullet && len(items) > 0 {
			items[len(items)-1] += " " + t // a bullet's wrapped line
		} else {
			para = append(para, t)
		}
	}
	flush()
	return items
}

// ParseConclusion splits the judge's markdown into its four sections.
func ParseConclusion(text string, agents []string) Conclusion {
	c := Conclusion{Raw: strings.TrimSpace(text), Agreed: []string{}, Disagreements: []Disagreement{}, NextSteps: []string{}}
	sections := map[string][]string{}
	cur := ""
	for _, line := range strings.Split(text, "\n") {
		if m := sectionRe.FindStringSubmatch(line); m != nil {
			cur = strings.ToLower(m[1])
			if strings.HasPrefix(cur, "disagree") {
				cur = "disagreements"
			} else if strings.HasPrefix(cur, "next") {
				cur = "next"
			}
			continue
		}
		if cur != "" {
			sections[cur] = append(sections[cur], line)
		}
	}
	c.Verdict = strings.TrimSpace(strings.Join(sections["verdict"], "\n"))
	c.Agreed = append(c.Agreed, BulletsOf(sections["agreed"])...)
	c.NextSteps = append(c.NextSteps, BulletsOf(sections["next"])...)
	for _, item := range BulletsOf(sections["disagreements"]) {
		c.Disagreements = append(c.Disagreements, ParseDisagreement(item, agents))
	}
	return c
}

// ParseDisagreement reads one disagreement bullet and extracts which side the judge backed.
func ParseDisagreement(item string, agents []string) Disagreement {
	d := Disagreement{Text: item}
	clean := strings.NewReplacer("**", "", "`", "").Replace(item)
	if m := whoRe.FindStringSubmatchIndex(clean); m != nil {
		who := strings.Trim(clean[m[2]:m[3]], ".,;")
		d.Who = who
		for _, a := range agents {
			if strings.EqualFold(a, who) {
				d.Who = a
			}
		}
		rest := strings.TrimSpace(clean[:m[0]] + clean[m[1]:])
		parts := []string{}
		for _, p := range strings.Split(rest, "|") {
			if p = strings.Trim(strings.TrimSpace(p), "—–-: "); p != "" {
				parts = append(parts, p)
			}
		}
		if len(parts) > 0 {
			d.Text = strings.Join(parts, " — ")
		}
	} else if strings.Contains(strings.ToLower(clean), "unresolved") {
		d.Who = "unresolved"
	}
	return d
}

// ParseVerdict reads the reviewer's last "VERDICT: …" and the "- file:line —
// why" lines after it. verdict is "" when there is none.
func ParseVerdict(text string) (verdict string, findings []ReviewFinding) {
	ms := verdictRe.FindAllStringSubmatchIndex(text, -1)
	if len(ms) == 0 {
		return "", nil
	}
	m := ms[len(ms)-1]
	word := strings.ToUpper(text[m[2]:m[3]])
	if strings.HasPrefix(word, "APPROVE") {
		verdict = "APPROVE"
	} else {
		verdict = "CHANGES"
	}
	for _, line := range strings.Split(text[m[1]:], "\n") {
		b := bulletRe.FindStringSubmatch(line)
		if b == nil {
			continue
		}
		body := strings.TrimSpace(strings.Trim(b[1], "*_ "))
		if body == "" {
			continue
		}
		f := ReviewFinding{Text: body}
		clean := strings.NewReplacer("`", "", "**", "").Replace(body)
		if fm := findingRe.FindStringSubmatch(clean); fm != nil && strings.ContainsAny(fm[1], "./") {
			f.File, f.Text = fm[1], strings.TrimSpace(fm[3])
			if n, err := strconv.Atoi(fm[2]); err == nil {
				f.Line = n
			}
		}
		findings = append(findings, f)
	}
	if verdict == "APPROVE" {
		return verdict, nil
	}
	return verdict, findings
}

// ParseNumstat parses `git diff --numstat` output into a DiffStat.
func ParseNumstat(s string) DiffStat {
	var st DiffStat
	for _, l := range strings.Split(s, "\n") {
		f := strings.Split(strings.TrimRight(l, "\r"), "\t")
		if len(f) < 3 {
			continue
		}
		st.Files++
		if n, err := strconv.Atoi(f[0]); err == nil {
			st.Add += n
		}
		if n, err := strconv.Atoi(f[1]); err == nil {
			st.Del += n
		}
		st.Paths = append(st.Paths, f[2])
	}
	return st
}
