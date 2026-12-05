"""Tests derived from reference/tilwa/tests/catalog.test.ts and v1 CEO rulings."""

import pytest

from apps.courses.domain import (
    FINISHED_SHARE,
    Standing,
    compute_standing,
    derive_course_code,
    has_loop,
)
from apps.courses.services import (
    CatalogContext,
    CatalogError,
    assign_course_major,
    catalog,
    catalogAction,
    create_course,
    create_faculty,
    create_major,
    get_study_map,
    import_study_map,
    list_faculties,
    list_visible_courses,
    set_course_prerequisites,
    unionTree,
)
from apps.courses.tests.conftest import create_ref_actor, link_advisor
from apps.reference.models import RefCourseAccess
from apps.reference.records import RecordRepository

pytestmark = pytest.mark.django_db

OPENAPI_COURSE_KEYS = {
    "id",
    "code",
    "title",
    "major_id",
    "prerequisites",
    "open_enrollment",
    "term",
}


def bil(en: str, ar: str | None = None) -> dict[str, str]:
    return {"ar": ar or f"عربي {en}", "en": en}


def _release_payload(concepts: list[dict], edges: list[dict]) -> dict:
    return {
        "graph": {"concepts": concepts, "edges": edges},
        "publishedBy": "inst-1",
        "publishedAt": "2026-11-30T00:00:00Z",
        "proposalIds": [],
        "fixture": False,
    }


@pytest.fixture
def seeded_catalog(tenant_ctx):
    repo = RecordRepository()
    instructor = create_ref_actor(
        "inst-1", "instructor", course_id="CET351", can_review=True, can_publish=True
    )
    student = create_ref_actor("stu-1", "student", course_id="CET351")
    advisor = create_ref_actor("adv-1", "advisor", course_id=None)
    link_advisor("adv-1", "stu-1")
    repo.create_course(
        "CET351",
        {"code": "CET351", "title": bil("First course", "مقرر أول")},
    )
    return {"repo": repo, "instructor": instructor, "student": student, "advisor": advisor}


def test_hierarchy_permissions_and_parent_checks(seeded_catalog):
    instructor = seeded_catalog["instructor"]
    student = seeded_catalog["student"]
    advisor = seeded_catalog["advisor"]
    reviewer_only = create_ref_actor(
        "inst-no-pub", "instructor", course_id="CET351", can_review=True, can_publish=False
    )
    audited: list[tuple[str, str, str]] = []

    def record_audit(actor: str, action: str, entity: str) -> None:
        audited.append((actor, action, entity))

    for actor in (student, advisor, reviewer_only):
        with pytest.raises(CatalogError) as exc:
            catalogAction(actor, {"action": "create-faculty", "name": bil("Engineering")})
        assert exc.value.status == 404
        assert exc.value.code == "not_found"

    faculty = catalogAction(
        instructor,
        {"action": "create-faculty", "name": bil("Engineering", "الهندسة")},
        audit=record_audit,
    )
    faculty_id = faculty["id"]
    assert faculty_id.startswith("faculty:")
    assert faculty["majors"] == []

    with pytest.raises(CatalogError) as exc:
        catalogAction(
            instructor,
            {
                "action": "create-major",
                "facultyId": "faculty:missing",
                "name": bil("AI"),
            },
        )
    assert exc.value.status == 404
    assert exc.value.code == "not_found"

    major = catalogAction(
        instructor,
        {
            "action": "create-major",
            "facultyId": faculty_id,
            "name": bil("Artificial Intelligence", "الذكاء الاصطناعي"),
        },
        audit=record_audit,
    )
    major_id = major["id"]
    assert major_id.startswith("major:")
    assert major["faculty_id"] == faculty_id

    with pytest.raises(CatalogError) as exc:
        catalogAction(
            instructor,
            {
                "action": "create-course",
                "majorId": "major:missing",
                "code": "NN101",
                "title": bil("Neural Networks"),
            },
        )
    assert exc.value.status == 404
    assert exc.value.code == "not_found"

    second = catalogAction(
        instructor,
        {
            "action": "create-course",
            "majorId": major_id,
            "code": "NN101",
            "title": bil("Neural Networks", "الشبكات العصبية"),
        },
        audit=record_audit,
    )
    second_id = second["id"]
    assert set(second.keys()) == OPENAPI_COURSE_KEYS

    # Ruling 5: course_access is granted ONLY to the creating instructor, not all memberships.
    access_rows = list(RefCourseAccess.objects.filter(course_id=second_id))
    assert len(access_rows) == 1
    assert access_rows[0].user_id == "inst-1"
    assert access_rows[0].access_role == "instructor"
    assert access_rows[0].can_review is True
    assert access_rows[0].can_publish is True

    assigned = catalogAction(
        instructor,
        {"action": "assign-course", "courseId": "CET351", "majorId": major_id},
        audit=record_audit,
    )
    assert assigned["major_id"] == major_id
    assert set(assigned.keys()) == OPENAPI_COURSE_KEYS

    faculties = list_faculties()
    assert len(faculties) == 1
    assert faculties[0]["id"] == faculty_id
    assert [m["id"] for m in faculties[0]["majors"]] == [major_id]

    inst_seen = catalog(instructor)
    assert sorted(c["id"] for c in inst_seen["courses"]) == sorted(["CET351", second_id])
    assert all(c["major_id"] == major_id for c in inst_seen["courses"])
    assert all(set(c.keys()) == OPENAPI_COURSE_KEYS for c in inst_seen["courses"])

    # Student is only enrolled in CET351 in catalog(), while GET /courses includes open_enrollment.
    stu_seen = catalog(student)
    assert [c["id"] for c in stu_seen["courses"]] == ["CET351"]
    visible = list_visible_courses(student)
    assert sorted(c["id"] for c in visible["items"]) == sorted(["CET351", second_id])
    assert visible["next_cursor"] is None

    assert [a[1] for a in audited] == [
        "catalog.faculty_created",
        "catalog.major_created",
        "catalog.course_created",
        "catalog.course_assigned",
    ]


def test_duplicate_course_detection_and_default_code_derivation(seeded_catalog):
    instructor = seeded_catalog["instructor"]
    faculty = create_faculty(instructor, bil("Computing"))
    major = create_major(instructor, faculty["id"], bil("Software"))
    other_major = create_major(instructor, faculty["id"], bil("Cybersecurity"))

    auto = create_course(instructor, major["id"], {"ar": "مقرر مؤقت", "en": "Temporary course"})
    assert auto["code"].startswith("TC-")
    assert len(auto["code"]) == 7

    fallback_code = derive_course_code("تعلّم الآلة", suffix_hex="a1b2")
    assert fallback_code == "COURSE-A1B2"

    # Duplicate code (case-insensitive) in the same major is rejected with 409 conflict.
    with pytest.raises(CatalogError) as exc:
        create_course(
            instructor,
            major["id"],
            {"ar": "اسم آخر", "en": "Another Title"},
            code=auto["code"].lower(),
        )
    assert exc.value.status == 409
    assert exc.value.code == "conflict"

    # Ruling 6: duplicate title on either en or ar (case-insensitive, trimmed) is rejected.
    with pytest.raises(CatalogError) as exc:
        create_course(
            instructor,
            major["id"],
            {"ar": "عنوان مختلف", "en": "  TEMPORARY COURSE  "},
            code="NEW101",
        )
    assert exc.value.status == 409

    with pytest.raises(CatalogError) as exc:
        create_course(
            instructor,
            major["id"],
            {"ar": "  مقرر مؤقت ", "en": "Distinct English"},
            code="NEW102",
        )
    assert exc.value.status == 409

    # Same title in another major is allowed.
    other = create_course(
        instructor, other_major["id"], {"ar": "مقرر مؤقت", "en": "Temporary course"}, code="CS101"
    )
    assert other["major_id"] == other_major["id"]


def test_visible_courses_for_advisor_and_pagination(seeded_catalog):
    repo = seeded_catalog["repo"]
    instructor = seeded_catalog["instructor"]
    advisor = seeded_catalog["advisor"]

    # Closed course where assigned student is NOT enrolled: hidden from advisor.
    repo.create_course(
        "CLOSED1",
        {"code": "CL101", "title": bil("Closed Unassigned"), "openEnrollment": False},
    )
    # Closed course where CET351 is swapped to closed: still visible to advisor via assigned student!
    cet = repo.get_course("CET351")
    repo.update_course(
        "CET351",
        {
            "code": cet.data.code,
            "title": {"ar": cet.data.title.ar, "en": cet.data.title.en},
            "openEnrollment": False,
        },
    )
    faculty = create_faculty(instructor, bil("Science"))
    major = create_major(instructor, faculty["id"], bil("Physics"))
    open_a = create_course(instructor, major["id"], bil("Physics I"), code="PH101")
    open_b = create_course(instructor, major["id"], bil("Physics II"), code="PH102")

    adv_visible = list_visible_courses(advisor)
    seen_ids = [c["id"] for c in adv_visible["items"]]
    assert "CET351" in seen_ids
    assert open_a["id"] in seen_ids
    assert open_b["id"] in seen_ids
    assert "CLOSED1" not in seen_ids

    page1 = list_visible_courses(advisor, limit=2)
    assert len(page1["items"]) == 2
    assert page1["next_cursor"] is not None
    page2 = list_visible_courses(advisor, limit=2, cursor=page1["next_cursor"])
    assert len(page2["items"]) == 1
    assert page2["next_cursor"] is None
    assert [c["id"] for c in page1["items"] + page2["items"]] == seen_ids

    with pytest.raises(CatalogError) as exc:
        list_visible_courses(advisor, limit=0)
    assert exc.value.status == 400
    with pytest.raises(CatalogError) as exc:
        list_visible_courses(advisor, cursor="bad-cursor")
    assert exc.value.status == 400


def test_union_tree_overlays_major_and_university_courses(seeded_catalog):
    repo = seeded_catalog["repo"]
    instructor = seeded_catalog["instructor"]
    student = seeded_catalog["student"]

    faculty = create_faculty(instructor, bil("Engineering"))
    ai_major = create_major(instructor, faculty["id"], bil("AI"))
    net_major = create_major(instructor, faculty["id"], bil("Networks"))

    assign_course_major(instructor, "CET351", ai_major["id"])
    nn = create_course(instructor, ai_major["id"], bil("Neural Networks"), code="NN101")
    dl = create_course(instructor, ai_major["id"], bil("Deep Learning"), code="DL201")
    nw = create_course(instructor, net_major["id"], bil("Networks 101"), code="NW101")

    gd_course = {
        "id": "c-gradient-descent",
        "label": {"ar": "الانحدار التدرّجي", "en": "Gradient Descent"},
        "scope": "course",
        "evidenceIds": ["ev-1"],
        "aliases": [],
    }
    deriv_foundation = {
        "id": "c-derivative",
        "label": {"ar": "المشتقة", "en": "Derivative"},
        "scope": "foundation",
        "evidenceIds": ["ev-1"],
        "aliases": [],
    }
    prereq_edge = {
        "from": "c-derivative",
        "to": "c-gradient-descent",
        "type": "prerequisite",
        "evidenceIds": ["ev-1"],
        "reason": bil("Computed from the derivative"),
    }

    for cid in ("CET351", nn["id"], dl["id"]):
        repo.create_graph_release(
            cid, f"rel:{cid}", _release_payload([gd_course, deriv_foundation], [prereq_edge])
        )
    repo.create_graph_release(
        nw["id"],
        f"rel:{nw['id']}",
        _release_payload(
            [
                {
                    "id": "c-routing",
                    "label": bil("Packet Routing"),
                    "scope": "course",
                    "evidenceIds": ["ev-2"],
                    "aliases": [],
                }
            ],
            [],
        ),
    )

    major_tree = unionTree(
        CatalogContext(user_id="inst-1", role="instructor", course_id="CET351"), "major"
    )
    assert len(major_tree["courses"]) == 3
    gd = next(c for c in major_tree["concepts"] if c["id"] == "c-gradient-descent")
    assert len(gd["courses"]) == 3
    assert gd["scope"] == "course"
    assert [c for c in major_tree["concepts"] if c["id"] == "c-gradient-descent"] == [gd]

    deriv = next(c for c in major_tree["concepts"] if c["id"] == "c-derivative")
    assert deriv["scope"] == "foundation"
    assert sorted(deriv["mentionedIn"]) == sorted(["CET351", nn["id"], dl["id"]])
    assert len(major_tree["edges"]) == 1
    assert sorted(major_tree["edges"][0]["courses"]) == sorted(["CET351", nn["id"], dl["id"]])

    uni_tree = unionTree(
        CatalogContext(user_id="inst-1", role="instructor", course_id="CET351"), "university"
    )
    assert len(uni_tree["courses"]) == 4

    # Student is only enrolled in CET351, so unionTree only overlays CET351.
    stu_tree = unionTree(student, "major")
    assert [c["id"] for c in stu_tree["courses"]] == ["CET351"]


def test_study_map_import_reimport_cycle_rejection_and_standing(seeded_catalog):
    repo = seeded_catalog["repo"]
    instructor = seeded_catalog["instructor"]
    student = seeded_catalog["student"]

    faculty = create_faculty(instructor, bil("Engineering"))
    major = create_major(instructor, faculty["id"], bil("Data Science"))

    plan = {
        "action": "import-study-map",
        "majorId": major["id"],
        "terms": [
            {
                "label": "Level 1 · Fall",
                "courses": [
                    {
                        "code": "GEN111",
                        "title": "Applied Mathematics I",
                        "requires": ["GEN011"],
                    }
                ],
            },
            {
                "label": "Level 2 · Fall",
                "courses": [
                    {
                        "code": "GEN211",
                        "title": "Probability & Statistics",
                        "requires": ["GEN111"],
                    },
                    {
                        "code": "CET251",
                        "title": "Artificial Intelligence",
                        "requires": ["GEN211"],
                    },
                ],
            },
        ],
    }

    # Student cannot import study map (404 not_found, Ruling 7).
    with pytest.raises(CatalogError) as exc:
        catalogAction(student, plan)
    assert exc.value.status == 404
    assert exc.value.code == "not_found"

    first = catalogAction(instructor, plan)
    assert first["courses"] == 3
    assert first["created"] == 3

    # Re-importing the same plan updates without duplicating courses.
    second = catalogAction(instructor, plan)
    assert second["created"] == 0

    smap = get_study_map(student, major["id"])
    assert smap["major"]["id"] == major["id"]
    assert [t["label"] for t in smap["terms"]] == ["Level 1 · Fall", "Level 2 · Fall"]
    maths = smap["terms"][0]["courses"][0]
    statistics = smap["terms"][1]["courses"][0]
    ai_course = smap["terms"][1]["courses"][1]

    # Ruling 6: plain string title in StudyMapImport becomes {ar: title, en: title}.
    assert maths["title"] == {"ar": "Applied Mathematics I", "en": "Applied Mathematics I"}
    assert maths["prerequisites"] == []
    assert repo.get_course(maths["id"]).data.extra["externalPrerequisites"] == ["GEN011"]
    assert statistics["prerequisites"] == [maths["id"]]
    assert ai_course["prerequisites"] == [statistics["id"]]
    assert set(maths.keys()) == OPENAPI_COURSE_KEYS

    # Direct & transitive prerequisite cycles are rejected with 409 conflict.
    with pytest.raises(CatalogError) as exc:
        set_course_prerequisites(instructor, maths["id"], [maths["id"]])
    assert exc.value.status == 409
    assert exc.value.code == "conflict"

    with pytest.raises(CatalogError) as exc:
        catalogAction(
            instructor,
            {
                "action": "set-prerequisites",
                "courseId": maths["id"],
                "prerequisites": [ai_course["id"]],
            },
        )
    assert exc.value.status == 409
    assert exc.value.code == "conflict"
    assert repo.get_course(maths["id"]).data.prerequisites == []

    # Ruling 4: caller-supplied standing and unlock maps; FINISHED_SHARE == 0.7.
    assert FINISHED_SHARE == 0.7
    assert catalog(student)["locked"] == []

    s_zero = compute_standing(3, 0)
    assert s_zero == Standing(assessable=3, percent=0, finished=False)
    assert statistics["id"] in catalog(student, standing={maths["id"]: s_zero})["locked"]
    assert catalog(instructor, standing={maths["id"]: s_zero})["locked"] == []

    # 2 of 3 is 67% (< 70%), still locked unless unlocked for this learner.
    s_two = compute_standing(3, 2)
    assert s_two == Standing(assessable=3, percent=67, finished=False)
    assert statistics["id"] in catalog(student, standing={maths["id"]: s_two})["locked"]
    assert (
        statistics["id"]
        not in catalog(
            student, standing={maths["id"]: s_two}, unlocked={statistics["id"]}
        )["locked"]
    )

    # 3 of 3 is 100% (>= 70%), unlocked.
    s_three = compute_standing(3, 3)
    assert s_three == Standing(assessable=3, percent=100, finished=True)
    assert catalog(student, standing={maths["id"]: s_three})["locked"] == []

    # Ruling 6: re-importing with CET251 omitted clears term and order on CET251.
    reduced_terms = [
        plan["terms"][0],
        {"label": "Level 2 · Fall", "courses": [plan["terms"][1]["courses"][0]]},
    ]
    updated_map = import_study_map(instructor, major["id"], reduced_terms)
    listed_codes = [c["code"] for t in updated_map["terms"] for c in t["courses"]]
    assert listed_codes == ["GEN111", "GEN211"]
    omitted_data = repo.get_course(ai_course["id"]).data
    assert "term" not in omitted_data.extra
    assert "order" not in omitted_data.extra


def test_study_map_import_rejects_whole_graph_and_internal_cycles_before_writing(seeded_catalog):
    repo = seeded_catalog["repo"]
    instructor = seeded_catalog["instructor"]
    faculty = create_faculty(instructor, bil("Engineering"))
    major_a = create_major(instructor, faculty["id"], bil("Major A"))
    major_b = create_major(instructor, faculty["id"], bil("Major B"))

    # Internal cycle inside study map import must reject without creating any courses.
    cyclic_terms = [
        {
            "label": "Term 1",
            "courses": [
                {"code": "CYC101", "title": "Cycle One", "requires": ["CYC102"]},
                {"code": "CYC102", "title": "Cycle Two", "requires": ["CYC101"]},
            ],
        }
    ]
    with pytest.raises(CatalogError) as exc:
        import_study_map(instructor, major_a["id"], cyclic_terms)
    assert exc.value.status == 409
    assert repo.list_courses(major_id=major_a["id"]) == []

    # Ruling 6: cycle check covers the WHOLE course graph, including courses outside terms.
    c_a1 = create_course(instructor, major_a["id"], bil("Foundations A"), code="FA101")
    c_b1 = create_course(instructor, major_b["id"], bil("External B"), code="EB101")
    c_a2 = create_course(instructor, major_a["id"], bil("Advanced A"), code="AA201")
    set_course_prerequisites(instructor, c_b1["id"], [c_a1["id"]])
    set_course_prerequisites(instructor, c_a2["id"], [c_b1["id"]])

    # Now FA101 -> AA201 in Major A study map (with AA201 omitted so AA201 keeps -> EB101 -> FA101)
    # creates a 3-course cycle across Major A and Major B that only whole-graph checking catches!
    cross_major_cycle = [
        {
            "label": "Term 1",
            "courses": [
                {"code": "FA101", "title": "Foundations A", "requires": ["AA201"]},
                {"code": "NEW301", "title": "Brand New Course", "requires": []},
            ],
        }
    ]
    with pytest.raises(CatalogError) as exc:
        import_study_map(instructor, major_a["id"], cross_major_cycle)
    assert exc.value.status == 409
    # Nothing was written or created because cycle check runs before writes (and inside atomic).
    assert all(c.data.code != "NEW301" for c in repo.list_courses(major_id=major_a["id"]))
    assert repo.get_course(c_a1["id"]).data.prerequisites == []



@pytest.mark.parametrize(
    "excluded_action",
    [
        "select-course",
        "unlock-course",
        "set-related-courses",
        "reset-workspace",
        "remove-structure",
        "restore-structure",
    ],
)
def test_out_of_v1_actions_and_unknown_fields_are_rejected(seeded_catalog, excluded_action):
    instructor = seeded_catalog["instructor"]
    with pytest.raises(CatalogError) as exc:
        catalogAction(instructor, {"action": excluded_action, "courseId": "CET351"})
    assert exc.value.status == 400
    assert exc.value.code == "validation_error"

    with pytest.raises(CatalogError) as exc2:
        catalogAction(
            instructor,
            {"action": "create-faculty", "name": bil("Valid"), "unexpected": True},
        )
    assert exc2.value.status == 400
    assert exc2.value.code == "validation_error"


def test_pure_has_loop_domain():
    assert has_loop({}) is False
    assert has_loop({"A": ["B"], "B": ["C"], "C": []}) is False
    assert has_loop({"A": ["B", "C"], "B": ["D"], "C": ["D"], "D": []}) is False
    assert has_loop({"A": ["A"]}) is True
    assert has_loop({"A": ["B"], "B": ["A"]}) is True
    assert has_loop({"X": ["Y"], "A": ["B"], "B": ["C"], "C": ["A"]}) is True


def test_standing_half_up_rounding_ties_and_threshold():
    # JS Math.round rounds .5 halves up (unlike Python round() bankers' rounding).
    assert compute_standing(0, 0) == Standing(assessable=0, percent=None, finished=False)
    assert compute_standing(200, 1) == Standing(assessable=200, percent=1, finished=False)
    assert compute_standing(200, 5) == Standing(assessable=200, percent=3, finished=False)
    assert compute_standing(8, 1) == Standing(assessable=8, percent=13, finished=False)
    assert compute_standing(10, 6) == Standing(assessable=10, percent=60, finished=False)
    assert compute_standing(10, 7) == Standing(assessable=10, percent=70, finished=True)


def test_prerequisites_deduplication_and_max_eight_boundary(seeded_catalog):
    instructor = seeded_catalog["instructor"]
    faculty = create_faculty(instructor, bil("Engineering"))
    major = create_major(instructor, faculty["id"], bil("Computer Engineering"))

    prereq_courses = [
        create_course(instructor, major["id"], bil(f"Prereq {i}"), code=f"PR10{i}")
        for i in range(1, 10)
    ]
    target = create_course(instructor, major["id"], bil("Capstone"), code="CP499")

    # Duplicate prerequisites are deduplicated while preserving order.
    p0, p1 = prereq_courses[0]["id"], prereq_courses[1]["id"]
    deduped = set_course_prerequisites(instructor, target["id"], [p1, p0, p1, p0])
    assert deduped["prerequisites"] == [p1, p0]

    # Exactly 8 prerequisites succeed.
    eight_ids = [c["id"] for c in prereq_courses[:8]]
    eight_res = set_course_prerequisites(instructor, target["id"], eight_ids)
    assert eight_res["prerequisites"] == eight_ids

    # 9 prerequisites fail with 400 validation_error and leave stored prerequisites untouched.
    nine_ids = [c["id"] for c in prereq_courses[:9]]
    with pytest.raises(CatalogError) as exc_nine:
        set_course_prerequisites(instructor, target["id"], nine_ids)
    assert exc_nine.value.status == 400
    assert exc_nine.value.code == "validation_error"
    assert seeded_catalog["repo"].get_course(target["id"]).data.prerequisites == eight_ids

    # StudyMapImport requires boundary: 8 succeeds (with case-insensitive dedup), 9 fails with 400.
    eight_codes = [f"EXT0{i}" for i in range(1, 9)]
    ok_map = import_study_map(
        instructor,
        major["id"],
        [
            {
                "label": "Term 1",
                "courses": [
                    {"code": "PR101", "title": "Prereq 1", "requires": eight_codes},
                    {"code": "PR102", "title": "Prereq 2", "requires": ["PR101", "pr101"]},
                ],
            }
        ],
    )
    pr102_in_map = ok_map["terms"][0]["courses"][1]
    assert pr102_in_map["prerequisites"] == [prereq_courses[0]["id"]]

    with pytest.raises(CatalogError) as exc_map_nine:
        import_study_map(
            instructor,
            major["id"],
            [
                {
                    "label": "Term 1",
                    "courses": [
                        {
                            "code": "PR101",
                            "title": "Prereq 1",
                            "requires": [*eight_codes, "EXT09"],
                        }
                    ],
                }
            ],
        )
    assert exc_map_nine.value.status == 400
    assert exc_map_nine.value.code == "validation_error"


def test_study_map_import_forbids_modifying_inaccessible_or_non_publishable_courses(seeded_catalog):
    repo = seeded_catalog["repo"]
    inst_a = seeded_catalog["instructor"]

    # inst_other has can_publish on OWN1, NOT on courses created by inst_a.
    repo.create_course("OWN1", {"code": "OWN101", "title": bil("Other Owned")})
    inst_other = create_ref_actor(
        "inst-other-map", "instructor", course_id="OWN1", can_review=True, can_publish=True
    )

    faculty = create_faculty(inst_a, bil("Engineering"))
    major = create_major(inst_a, faculty["id"], bil("Systems"))

    initial_map = import_study_map(
        inst_a,
        major["id"],
        [
            {
                "label": "Term 1",
                "courses": [
                    {"code": "SYS101", "title": "Systems I", "requires": []},
                ],
            }
        ],
    )
    sys101_id = initial_map["terms"][0]["courses"][0]["id"]

    # 1. inst_other cannot overwrite SYS101 via study-map import, and no partial new course is written.
    with pytest.raises(CatalogError) as exc_overwrite:
        import_study_map(
            inst_other,
            major["id"],
            [
                {
                    "label": "Term X",
                    "courses": [
                        {"code": "NEW101", "title": "Sneaky New", "requires": []},
                        {"code": "SYS101", "title": "Hijacked Systems", "requires": []},
                    ],
                }
            ],
        )
    assert exc_overwrite.value.status == 404
    assert exc_overwrite.value.code == "not_found"
    assert [c.course_id for c in repo.list_courses(major_id=major["id"])] == [sys101_id]
    assert repo.get_course(sys101_id).data.title.en == "Systems I"
    assert repo.get_course(sys101_id).data.extra["term"] == "Term 1"

    # 2. inst_other cannot omit SYS101 to clear its term/order either, and NEW201 is not written.
    with pytest.raises(CatalogError) as exc_omit:
        import_study_map(
            inst_other,
            major["id"],
            [
                {
                    "label": "Term Y",
                    "courses": [
                        {"code": "NEW201", "title": "Only New", "requires": []},
                    ],
                }
            ],
        )
    assert exc_omit.value.status == 404
    assert exc_omit.value.code == "not_found"
    assert [c.course_id for c in repo.list_courses(major_id=major["id"])] == [sys101_id]
    assert repo.get_course(sys101_id).data.extra["term"] == "Term 1"
    assert repo.get_course(sys101_id).data.extra["order"] == 0

    # 3. Granting inst_other review-only (can_publish=False) on SYS101 STILL forbids modifying SYS101
    # across study-map import, assign_course_major, and set_course_prerequisites.
    from apps.reference.managers import require_tenant_id

    RefCourseAccess(
        tenant_id=require_tenant_id(),
        user_id=inst_other["user_id"],
        course_id=sys101_id,
        access_role="instructor",
        active=True,
        can_review=True,
        can_publish=False,
    ).save(force_insert=True)

    with pytest.raises(CatalogError) as exc_rev_map:
        import_study_map(
            inst_other,
            major["id"],
            [{"label": "Term Z", "courses": [{"code": "SYS101", "title": "Edited", "requires": []}]}],
        )
    assert exc_rev_map.value.status == 404
    assert repo.get_course(sys101_id).data.title.en == "Systems I"

    other_major = create_major(inst_a, faculty["id"], bil("Other Major"))
    with pytest.raises(CatalogError) as exc_rev_assign:
        assign_course_major(inst_other, sys101_id, other_major["id"])
    assert exc_rev_assign.value.status == 404

    with pytest.raises(CatalogError) as exc_rev_prereq:
        set_course_prerequisites(inst_other, sys101_id, [])
    assert exc_rev_prereq.value.status == 404

    # 4. Importing brand-new courses into a major with no modified existing courses still works.
    fresh_map = import_study_map(
        inst_other,
        other_major["id"],
        [{"label": "Level 1", "courses": [{"code": "FR101", "title": "Fresh Course", "requires": []}]}],
    )
    fr_id = fresh_map["terms"][0]["courses"][0]["id"]
    assert RefCourseAccess.objects.filter(
        user_id=inst_other["user_id"], course_id=fr_id, can_publish=True
    ).exists()



def test_out_of_scope_course_mutations_return_404_never_403(seeded_catalog):
    repo = seeded_catalog["repo"]
    instructor = seeded_catalog["instructor"]
    repo.create_course("OWNED1", {"code": "OWN101", "title": bil("Owned Course")})
    other_inst = create_ref_actor(
        "inst-other", "instructor", course_id="OWNED1", can_review=True, can_publish=True
    )
    faculty = create_faculty(instructor, bil("Engineering"))
    major = create_major(instructor, faculty["id"], bil("AI"))
    other_course = create_course(other_inst, major["id"], bil("Other Course"), code="OT101")


    # inst-other has can_publish on OT101, NOT on CET351 -> assigning or linking CET351 returns 404.
    with pytest.raises(CatalogError) as exc1:
        assign_course_major(other_inst, "CET351", major["id"])
    assert exc1.value.status == 404
    assert exc1.value.code == "not_found"

    with pytest.raises(CatalogError) as exc2:
        set_course_prerequisites(other_inst, other_course["id"], ["CET351"])
    assert exc2.value.status == 404
    assert exc2.value.code == "not_found"


def test_union_tree_links_approved_material_evidence_and_layout(seeded_catalog, monkeypatch):
    from types import SimpleNamespace

    import apps.courses.services as services_mod

    repo = seeded_catalog["repo"]
    instructor = seeded_catalog["instructor"]
    repo.create_graph_release(
        "CET351",
        "rel:cet",
        _release_payload(
            [
                {
                    "id": "c-loss",
                    "label": bil("Loss Function"),
                    "scope": "course",
                    "evidenceIds": ["ev-approved"],
                    "aliases": [],
                }
            ],
            [],
        ),
    )

    fake_version = SimpleNamespace(
        id="mv-1",
        course_id="CET351",
        source_key="CET351-L1",
        title="Lecture 1",
        role="instructor",
        metadata={"documentHash": "hash123", "originalFilename": "Lec 1-ML.pdf"},
    )
    fake_chunk = SimpleNamespace(id="ev-approved", version_id="mv-1")

    class _FakeQS(list):
        def order_by(self, *_args):
            return self

    monkeypatch.setattr(
        services_mod.RefMaterialVersion.objects,
        "filter",
        lambda **_kw: _FakeQS([fake_version]),
    )
    monkeypatch.setattr(
        services_mod.RefEvidenceChunk.objects,
        "filter",
        lambda **_kw: _FakeQS([fake_chunk]),
    )
    monkeypatch.setattr(
        services_mod.RecordRepository,
        "get_tree_layout",
        lambda _self, key: {"positions": {"c-loss": {"x": 10, "y": 20}}}
        if key == "tree_layout:course:CET351"
        else None,
    )

    tree = unionTree(instructor, "major")
    assert tree["layoutKey"] == "tree_layout:course:CET351"
    assert tree["layout"] == {"c-loss": {"x": 10, "y": 20}}
    assert tree["materials"] == [
        {
            "id": "CET351:instructor:hash123",
            "courseId": "CET351",
            "title": "Lec 1-ML",
            "role": "instructor",
            "versionIds": ["mv-1"],
            "conceptIds": ["c-loss"],
        }
    ]

