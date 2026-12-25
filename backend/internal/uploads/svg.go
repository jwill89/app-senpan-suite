package uploads

import (
	"bytes"
	"encoding/xml"
	"errors"
	"io"
	"slices"
	"strings"
)

// SVG uploads are the one image type we accept that is XML/script-capable rather
// than inert raster bytes. An uploaded SVG is served from our own origin (opening
// it directly is a full script-execution context) and is also inlined via v-html
// on the public player board (the theme "board flourish"). So a raw SVG is a
// stored-XSS vector. SanitizeSVG neutralizes it server-side at upload time.
//
// Approach: parse the markup and re-serialize it, keeping only safe tokens.
//   - only the elements that draw (drawingElements) are kept; any other is dropped
//     with its whole subtree: <script>, <foreignObject> and the HTML that embeds
//     (<iframe>, <object>), and <style>, which can carry page-wide CSS injection -
//     url()/@import/expression() - once the SVG is inlined
//   - SMIL animation elements (<animate>/<set>/...) that target href or an event
//     attribute are dropped (they can set javascript: at runtime)
//   - event-handler attributes (any name starting with "on") are removed
//   - an element or attribute whose name isn't one without its prefix is dropped
//   - href/xlink:href/src are kept only when they are safe local fragment refs
//     ("#id") - javascript:, data:, and external URLs are removed
//   - a style attribute is taken apart: each declaration naming an SVG
//     presentation attribute, with a value that loads and runs nothing, becomes
//     that attribute (the page's Content-Security-Policy refuses style attributes
//     in the inlined markup, and a presentation attribute draws the same); the
//     rest of the declarations are dropped
//   - comments, processing instructions, and DTD/DOCTYPE directives are dropped
//
// Namespaces are flattened to literal prefixes on output so Go's xml encoder
// re-emits xlink:href etc. verbatim rather than mangling the namespace map.
//
// Returns the cleaned bytes and true when the input parsed and had an <svg> root;
// false means the upload is not a usable SVG and should be rejected.
func SanitizeSVG(raw []byte) ([]byte, bool) {
	dec := xml.NewDecoder(bytes.NewReader(raw))
	dec.Strict = false
	dec.Entity = xml.HTMLEntity // predefined + HTML entities; no external entity expansion

	var out bytes.Buffer
	enc := xml.NewEncoder(&out)

	sawSVG := false
	skipDepth := 0 // >0 while inside a dropped element's subtree

	for {
		tok, err := dec.Token()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return nil, false
		}

		switch t := tok.(type) {
		case xml.StartElement:
			if skipDepth > 0 {
				skipDepth++
				continue
			}
			if !drawingElements[strings.ToLower(t.Name.Local)] || isDangerousAnimation(t) {
				skipDepth = 1
				continue
			}
			if strings.EqualFold(t.Name.Local, "svg") {
				sawSVG = true
			}
			el := xml.StartElement{Name: flattenXMLName(t.Name), Attr: sanitizeSVGAttrs(t.Attr)}
			if err := enc.EncodeToken(el); err != nil {
				return nil, false
			}
		case xml.EndElement:
			if skipDepth > 0 {
				skipDepth--
				continue
			}
			if err := enc.EncodeToken(xml.EndElement{Name: flattenXMLName(t.Name)}); err != nil {
				return nil, false
			}
		case xml.CharData:
			if skipDepth > 0 {
				continue
			}
			if err := enc.EncodeToken(t); err != nil {
				return nil, false
			}
		case xml.Comment, xml.ProcInst, xml.Directive:
			// Dropped: comments are noise, and PIs (<?xml-stylesheet?>) and DTD
			// directives can pull in external resources / define entities.
			continue
		}
	}

	if err := enc.Flush(); err != nil {
		return nil, false
	}
	if !sawSVG {
		return nil, false
	}
	return out.Bytes(), true
}

// drawingElements are the SVG elements kept, by their names in lower case: the shapes,
// the text, what groups them, what they are painted with, and their animation. What is
// not here is dropped, so an element nobody thought of can't bring a script in. <image>
// is not, since every picture it could name would be dropped with its href.
var drawingElements = map[string]bool{
	"svg": true, "g": true, "defs": true, "symbol": true, "use": true, "a": true, "switch": true, "view": true,
	"title": true, "desc": true,
	"path": true, "rect": true, "circle": true, "ellipse": true, "line": true, "polyline": true, "polygon": true,
	"text": true, "tspan": true, "textpath": true,
	"lineargradient": true, "radialgradient": true, "stop": true, "pattern": true,
	"clippath": true, "mask": true, "marker": true,
	"filter": true, "feblend": true, "fecolormatrix": true, "fecomponenttransfer": true, "fecomposite": true,
	"feconvolvematrix": true, "fediffuselighting": true, "fedisplacementmap": true, "fedistantlight": true,
	"fedropshadow": true, "feflood": true, "fefunca": true, "fefuncb": true, "fefuncg": true, "fefuncr": true,
	"fegaussianblur": true, "feimage": true, "femerge": true, "femergenode": true, "femorphology": true,
	"feoffset": true, "fepointlight": true, "fespecularlighting": true, "fespotlight": true, "fetile": true,
	"feturbulence": true,
	"animate":      true, "animatemotion": true, "animatetransform": true, "mpath": true, "set": true,
}

// isPlainName reports whether an attribute's name can stand without its prefix, as it is written
// out: one that starts with a letter and holds no colon. ":set" and the "1" of "x:1"
// aren't names in XML, so the drawing would no longer open, and no check by name
// would know them.
func isPlainName(local string) bool {
	if local == "" || strings.Contains(local, ":") {
		return false
	}
	first := local[0] | 0x20 // lowercase
	return first >= 'a' && first <= 'z' || local[0] == '_'
}

// isDangerousAnimation reports whether a SMIL animation element targets a URL or
// event attribute, e.g. <set attributeName="href" to="javascript:alert(1)"/>,
// which would inject script at animation time. Transform/motion animations that
// don't target href/on* are left alone.
func isDangerousAnimation(e xml.StartElement) bool {
	switch strings.ToLower(e.Name.Local) {
	case "set", "animate", "animatetransform", "animatemotion":
	default:
		return false
	}
	for _, a := range e.Attr {
		if strings.EqualFold(a.Name.Local, "attributeName") {
			v := strings.ToLower(strings.TrimSpace(a.Value))
			// Strip any namespace prefix ("xlink:href" -> "href") before
			// comparing, so a namespaced URL target can't slip past this check
			// and yield stored XSS when animated to a javascript: value.
			if i := strings.LastIndex(v, ":"); i >= 0 {
				v = v[i+1:]
			}
			if v == "href" || v == "src" || strings.HasPrefix(v, "on") {
				return true
			}
		}
	}
	return false
}

// sanitizeSVGAttrs drops event-handler and unsafe-reference attributes, turns a
// style attribute into presentation attributes, and flattens the remaining names
// for verbatim re-encoding.
func sanitizeSVGAttrs(attrs []xml.Attr) []xml.Attr {
	cleaned := make([]xml.Attr, 0, len(attrs))
	var styled []xml.Attr
	for _, a := range attrs {
		local := strings.ToLower(a.Name.Local)
		if strings.HasPrefix(local, "on") || !isPlainName(local) { // onload, onclick, onmouseover, ...
			continue
		}
		switch local {
		case "href", "src":
			if !isSafeSVGRef(a.Value) {
				continue
			}
		case "style":
			if a.Name.Space == "" {
				styled = presentationAttrs(a.Value)
			}
			continue
		}
		cleaned = append(cleaned, xml.Attr{Name: flattenXMLName(a.Name), Value: a.Value})
	}
	// A declaration in the style attribute outranks the attribute of the same name,
	// so it replaces one already there.
	for _, p := range styled {
		cleaned = slices.DeleteFunc(cleaned, func(a xml.Attr) bool { return strings.EqualFold(a.Name.Local, p.Name.Local) })
		cleaned = append(cleaned, p)
	}
	return cleaned
}

// presentationAttributes are the SVG presentation attributes a style declaration may
// become: each takes the same value as the CSS property of its name.
var presentationAttributes = map[string]bool{
	"alignment-baseline": true, "baseline-shift": true, "clip-rule": true, "color": true,
	"color-interpolation": true, "color-interpolation-filters": true, "direction": true,
	"display": true, "dominant-baseline": true, "fill": true, "fill-opacity": true,
	"fill-rule": true, "flood-color": true, "flood-opacity": true, "font-family": true,
	"font-size": true, "font-size-adjust": true, "font-stretch": true, "font-style": true,
	"font-variant": true, "font-weight": true, "image-rendering": true, "letter-spacing": true,
	"lighting-color": true, "opacity": true, "overflow": true, "paint-order": true,
	"pointer-events": true, "shape-rendering": true, "stop-color": true, "stop-opacity": true,
	"stroke": true, "stroke-dasharray": true, "stroke-dashoffset": true, "stroke-linecap": true,
	"stroke-linejoin": true, "stroke-miterlimit": true, "stroke-opacity": true,
	"stroke-width": true, "text-anchor": true, "text-decoration": true, "text-rendering": true,
	"unicode-bidi": true, "vector-effect": true, "visibility": true, "word-spacing": true,
	"writing-mode": true,
}

// presentationAttrs reads a style attribute's declarations and returns, in order,
// one attribute for each that names a presentation attribute with a safe value.
func presentationAttrs(style string) []xml.Attr {
	var attrs []xml.Attr
	for declaration := range strings.SplitSeq(style, ";") {
		name, value, ok := strings.Cut(declaration, ":")
		if !ok {
			continue
		}
		name = strings.ToLower(strings.TrimSpace(name))
		value = strings.TrimSpace(value)
		if i := strings.LastIndexByte(value, '!'); i >= 0 && strings.EqualFold(strings.TrimSpace(value[i+1:]), "important") {
			value = strings.TrimSpace(value[:i])
		}
		if !presentationAttributes[name] || value == "" || hasDangerousCSS(value) ||
			strings.ContainsAny(value, "\\\"<>{}") {
			continue
		}
		attrs = slices.DeleteFunc(attrs, func(a xml.Attr) bool { return a.Name.Local == name })
		attrs = append(attrs, xml.Attr{Name: xml.Name{Local: name}, Value: value})
	}
	return attrs
}

// isSafeSVGRef reports whether an href/src value is a safe local fragment
// reference (e.g. "#gradient1"). Everything else - javascript:, data:, and
// absolute/relative external URLs - is rejected so the attribute is dropped.
func isSafeSVGRef(v string) bool {
	return strings.HasPrefix(strings.TrimSpace(v), "#")
}

// hasDangerousCSS reports whether a style declaration's value carries a script or
// resource-loading vector: javascript:/expression() run script, while url() and
// @import can pull in external resources or inject page-wide CSS when the SVG is
// inlined. Any of them means the declaration is dropped.
func hasDangerousCSS(v string) bool {
	l := strings.ToLower(v)
	return strings.Contains(l, "javascript:") ||
		strings.Contains(l, "expression(") ||
		strings.Contains(l, "url(") ||
		strings.Contains(l, "@import")
}

// flattenXMLName collapses a namespaced xml.Name into a single literal Local name
// (clearing Space) so the encoder writes it verbatim instead of synthesizing new
// namespace prefixes. Known SVG namespaces get their conventional prefix; xmlns
// declarations are preserved literally.
func flattenXMLName(n xml.Name) xml.Name {
	switch n.Space {
	case "":
		return xml.Name{Local: n.Local}
	case "xmlns":
		return xml.Name{Local: "xmlns:" + n.Local}
	case "http://www.w3.org/1999/xlink":
		return xml.Name{Local: "xlink:" + n.Local}
	default:
		// Default SVG namespace and anything else: emit the bare local name.
		return xml.Name{Local: n.Local}
	}
}
