use relay360_core::{
    message::EmailContent,
    templates::{EmailTemplate, TemplateFormat},
};
use std::collections::BTreeMap;
fn template(body: &str) -> EmailTemplate {
    EmailTemplate {
        name: "confirm".into(),
        subject: "Hello {{name}}".into(),
        format: TemplateFormat::Html,
        body: body.into(),
    }
}
fn values() -> BTreeMap<String, String> {
    BTreeMap::from([
        ("name".into(), "<Alex & \"friend\">".into()),
        ("link".into(), "https://example.test/confirm?a=1&b=2".into()),
    ])
}
#[test]
fn escapes_html_and_links_but_preserves_subject_and_plain_text() {
    let t = template("<p>{{name}}</p><a href=\"{{url:link}}\">Confirm</a>");
    let result = t.render(&values()).unwrap();
    assert_eq!(result.subject, "Hello <Alex & \"friend\">");
    let EmailContent::Html { body } = result.content else {
        panic!()
    };
    assert_eq!(
        body,
        "<p>&lt;Alex &amp; &quot;friend&quot;&gt;</p><a href=\"https://example.test/confirm?a=1&amp;b=2\">Confirm</a>"
    );
    let mut t = template("{{name}}");
    t.format = TemplateFormat::Text;
    assert_eq!(
        t.render(&BTreeMap::from([("name".into(), "<Alex>".into())]))
            .unwrap()
            .content,
        EmailContent::Text {
            body: "<Alex>".into()
        }
    );
}
#[test]
fn rejects_unsafe_contexts_syntax_and_values() {
    for body in [
        "<a href=\"{{name}}\">X</a>",
        "<p title=\">{{name}}\">X</p>",
        "<script>{{name}}</script>",
        "<a onclick='go( href=\"{{url:link}}\" )'>X</a>",
        "<a title=' href=\"{{url:link}}\"'>X</a>",
        "<style>{{name}}</style>",
        "<!-- {{name}} -->",
        "<textarea>{{name}}</textarea>",
        "<svg>{{name}}</svg>",
        "<p {{name}}>",
        "{{{name}}}",
        "{{name",
        "name}}",
        "<a href=\"prefix{{url:link}}\">X</a>",
        "<a href='{{url:link}}'>X</a>",
    ] {
        assert!(template(body).validate().is_err(), "{body}");
    }
    let t = template("<p>{{name}}</p><a href=\"{{url:link}}\">X</a>");
    for url in [
        "javascript:alert(1)",
        "data:text/html,x",
        "//example.test",
        "https://",
        "http:///bad",
        "https://example.test/\n",
    ] {
        let mut v = values();
        v.insert("link".into(), url.into());
        assert!(t.render(&v).is_err(), "{url}");
    }
    let mut v = values();
    v.insert("name".into(), "Alex\r\nBcc: other@example.test".into());
    assert!(t.render(&v).is_err());
    assert!(t.render(&BTreeMap::new()).is_err());
    let mut v = values();
    v.insert("extra".into(), "value".into());
    assert!(t.render(&v).is_err());
    let mut v = values();
    v.insert("name".into(), "x".repeat(65_537));
    assert!(t.render(&v).is_err());
    let mut t = template("{{name}}");
    t.name = "../other".into();
    assert!(t.validate().is_err());
}
