package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"net/textproto"
	"net/url"
)

// site is the address the requests are made to. They never leave the process.
const site = "https://localhost"

// obj is a JSON object, sent or answered.
type obj = map[string]any

// inProcess answers requests from the handler itself, each visitor's as from an address of
// its own: the server limits what one address may send.
type inProcess struct {
	handler http.Handler
	addr    string
}

func (p inProcess) RoundTrip(r *http.Request) (*http.Response, error) {
	r = r.Clone(r.Context())
	r.RemoteAddr = p.addr
	if r.Body == nil {
		r.Body = http.NoBody
	}
	rec := httptest.NewRecorder()
	p.handler.ServeHTTP(rec, r)
	return rec.Result(), nil
}

// browser is someone using the site: staff once signed in, or a visitor.
type browser struct {
	s    *seeder
	http *http.Client
}

// browser is a new one, at an address of its own.
func (s *seeder) browser() *browser {
	s.browsers++
	jar, _ := cookiejar.New(nil) // New fails only on options, and these are none
	return &browser{s, &http.Client{
		Jar:       jar,
		Transport: inProcess{s.handler, fmt.Sprintf("198.51.%d.%d:40000", s.browsers/250, 1+s.browsers%250)},
		CheckRedirect: func(*http.Request, []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}}
}

// send makes a request of the API and answers the object it answers. The first one that is
// refused ends the seed: from then on every call does nothing.
func (b *browser) send(method, path string, body any) obj {
	if b.s.err != nil {
		return obj{}
	}
	raw, err := json.Marshal(body)
	if err != nil {
		b.s.err = err
		return obj{}
	}
	return b.do(method, "/api/v1"+path, "application/json", raw)
}

func (b *browser) post(path string, body obj) obj { return b.send(http.MethodPost, path, body) }

// file is one file of an upload.
type file struct {
	field, name, kind string
	data              []byte
}

// upload posts a form of text fields and files.
func (b *browser) upload(path string, fields map[string]string, files ...file) obj {
	if b.s.err != nil {
		return obj{}
	}
	var body bytes.Buffer
	form := multipart.NewWriter(&body)
	var errs []error
	for k, v := range fields {
		errs = append(errs, form.WriteField(k, v))
	}
	for _, f := range files {
		part, err := form.CreatePart(textproto.MIMEHeader{
			"Content-Disposition": {fmt.Sprintf(`form-data; name=%q; filename=%q`, f.field, f.name)},
			"Content-Type":        {f.kind},
		})
		if err != nil {
			b.s.err = err
			return obj{}
		}
		_, err = part.Write(f.data)
		errs = append(errs, err)
	}
	if err := errors.Join(append(errs, form.Close())...); err != nil {
		b.s.err = err
		return obj{}
	}
	return b.do(http.MethodPost, "/api/v1"+path, form.FormDataContentType(), body.Bytes())
}

// open follows a link to a page, for the cookie it leaves.
func (b *browser) open(link string) {
	u, err := url.Parse(link)
	if err != nil {
		b.s.err = errors.Join(b.s.err, err)
		return
	}
	if b.s.err == nil {
		b.do(http.MethodGet, u.Path, "", nil)
	}
}

func (b *browser) do(method, path, kind string, body []byte) obj {
	out, err := b.exchange(b.s.ctx, method, path, kind, body)
	if err != nil {
		b.s.err = fmt.Errorf("%s %s: %w", method, path, err)
		return obj{}
	}
	return out
}

func (b *browser) exchange(ctx context.Context, method, path, kind string, body []byte) (out obj, err error) {
	req, err := http.NewRequestWithContext(ctx, method, site+path, bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	if kind != "" {
		req.Header.Set("Content-Type", kind)
	}
	resp, err := b.http.Do(req)
	if err != nil {
		return nil, err
	}
	defer func() { err = errors.Join(err, resp.Body.Close()) }()
	raw, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, err
	}
	if resp.StatusCode >= http.StatusBadRequest {
		return nil, fmt.Errorf("%d %s", resp.StatusCode, raw)
	}
	out = obj{}
	if len(raw) > 0 && raw[0] == '{' {
		err = json.Unmarshal(raw, &out)
	}
	return out, err
}

// id is an answer's id, or 0.
func id(o obj) int { return number(o, "id") }

func number(o obj, key string) int {
	n, _ := o[key].(float64)
	return int(n)
}

func text(o obj, key string) string {
	v, _ := o[key].(string)
	return v
}

// list is the objects under key.
func list(o obj, key string) []obj {
	items, _ := o[key].([]any)
	out := make([]obj, 0, len(items))
	for _, item := range items {
		if m, ok := item.(obj); ok {
			out = append(out, m)
		}
	}
	return out
}
