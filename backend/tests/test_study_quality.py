"""Regression cases from authenticated rehearsals. No external calls or course fixtures."""

import asyncio
import json
from copy import deepcopy
from unittest.mock import Mock

import pytest

from app.services import study_quality as quality
from app.services.bilingual import pair, split_pair
from app.services.exams.marking import _read_marks
from app.services.study_arithmetic import (
    conflicting_numbers,
    exponential_mismatch,
    inconsistent_sum,
)
from app.services.study_conditions import assumptions
from app.services.study_progress import Stage, report, reporting


def item(n=1):
    return {
        "question": f"In block {n}, how many values are in a two by three matrix?",
        "answer": "B",
        "options": ["5", "6", "3", "2"],
        "explanation": pair("There are 2 × 3 = 6 values.", "共有 2 × 3 = 6 个值。"),
    }


def checks(*keys):
    return json.dumps(
        {
            "checks": [
                {"id": i + 1, "key": key, "result": "Six entries."} for i, key in enumerate(keys)
            ]
        }
    )


def updates(replace):
    return json.dumps({"repairs": [{"id": 1, "replace": replace}]})


def grader(*answers):
    model = Mock(provider="deepseek")
    model.complete.side_effect = answers
    return model


def test_two_models_check_repairs_without_revealing_an_answer_to_the_solver():
    broken = {**item(), "answer": "A"}
    model = grader(checks("B"), updates(item()), checks("B"), '{"repairs":[]}')
    progress = []
    with reporting(progress.append):
        result = quality.review(model, "quiz", "Private evidence and its answer", [broken])
    assert result == [item()]
    assert progress == [60, 75, 85]
    for i, call in enumerate(model.complete.call_args_list):
        payload = json.loads(call.kwargs["messages"][-1]["content"])
        if i % 2 == 0:
            assert call.kwargs["thinking"] and not call.kwargs["editor"]
            assert payload == {
                "problems": [
                    {"id": 1, "question": broken["question"], "options": broken["options"]}
                ]
            }
        else:
            assert call.kwargs["editor"]
            assert payload["required_ids"] == ([1] if i == 1 else [])


def test_malformed_review_retries_only_the_proofreading_step():
    model = grader(checks("B"), "", '```json\n{"repairs":[]}\n```')
    assert quality.review(model, "exercise", "", [item()]) == [item()]
    first, retry = model.complete.call_args_list[1:]
    assert "response_format" in first.kwargs
    assert "response_format" not in retry.kwargs
    assert first.kwargs["messages"][1] == retry.kwargs["messages"][1]


def test_twice_empty_review_falls_back_to_small_groups_with_original_ids():
    model = grader(checks(*"BBBB"), "", "", '{"repairs":[]}', '{"repairs":[]}')
    rows = [item(i) for i in range(4)]
    assert quality.review(model, "exercise", "", rows) == rows
    reviewed = [
        json.loads(c.kwargs["messages"][-1]["content"])["items"]
        for c in model.complete.call_args_list[-2:]
    ]
    assert sorted([row["id"] for row in group] for group in reviewed) == [[1, 2], [3, 4]]


@pytest.mark.parametrize(
    "invalid",
    [
        "",
        "bad",
        "[]",
        '{"checks":[]}',
        checks("E"),
        '{"checks":[{"id":true,"key":"B","result":"Six"}]}',
        '{"checks":[{"id":1,"key":"B","result":"x"},{"id":1,"key":"A","result":"x"}]}',
        '{"checks":[{"id":1,"key":"B","result":""}]}',
        checks("B") + checks("A"),
    ],
)
def test_missing_repeated_or_untrusted_blind_marks_are_never_accepted(invalid):
    with pytest.raises(ValueError):
        quality.review(grader(invalid, invalid), "quiz", "", [item()])


@pytest.mark.parametrize(
    "bad",
    [
        '{"repairs":[]}',
        updates(item()),
        updates({**item(), "type": "vocab"}),
        updates({**item(), "visual_ref": "V1"}),
        updates({**item(), "options": []}),
    ],
)
def test_reviewer_cannot_omit_a_required_change_or_alter_its_type(bad):
    with pytest.raises(ValueError):
        quality.review(grader(checks("FIX"), bad, bad), "quiz", "", [item()])


def test_repeated_conflict_cannot_be_saved():
    bad = {**item(), "answer": "A"}
    model = grader(checks("B"), updates(item()), checks("A"), updates(bad), checks("B"))
    with pytest.raises(ValueError, match="disagrees"):
        quality.review(model, "exercise", "", [bad])


def test_visual_solver_gets_only_its_visible_caption():
    row = quality._blind_input(
        7, {**item(), "visual_ref": "V2"}, "[V1] other\n[V2] 2 by 3\nAnswers: B"
    )
    assert row["figure"] == "2 by 3"
    assert "explanation" not in row and "answer" not in row


def test_keys_are_balanced_but_always_point_to_same_answer():
    result = quality.finalize([item(i) for i in range(12)], 12)
    assert sorted(row["answer"] for row in result) == list("AAABBBCCCDDD")
    assert all(row["options"]["ABCD".index(row["answer"])] == "6" for row in result)


@pytest.mark.parametrize("text", ["Both of the above", "A and B", "Choice B is correct", "选项 B"])
def test_do_not_shuffle_a_letter_reference(text):
    row = item()
    row["options"][-1] = text
    original = deepcopy(row)
    assert quality.finalize([row], 1) == [original]


def test_rejects_slightly_reformatted_math_from_a_real_paper():
    evidence = "Calculate the derivative of the polynomial (x-2)(3x+x²)²."
    copied = {**item(), "question": "Calculate the derivative of the polynomial (x-2)(3x+x^2)^2."}
    with pytest.raises(ValueError, match="copied"):
        quality.finalize([copied], 1, evidence=evidence)


@pytest.mark.parametrize(
    "rows,n",
    [
        ([item()], 2),
        ([item(), item()], 2),
        ([{**item(), "answer": "X"}], 1),
        ([{**item(), "options": ["6", "6", "7", "8"]}], 1),
        ([{**item(), "options": ["A. 6", "5", "7", "8"]}], 1),
        ([{**item(), "explanation": "Six."}], 1),
        ([{"type": "vocab", "front": "What is the input?", "back": "Missing translation"}], 1),
        (
            [
                {
                    "question_text": "What is the output?",
                    "correct_answer": pair("It is 4.", "结果是 5。"),
                }
            ],
            1,
        ),
    ],
)
def test_invalid_set_cannot_be_saved(rows, n):
    with pytest.raises(ValueError):
        quality.finalize(rows, n)


@pytest.mark.parametrize(
    "expr",
    [
        "40/9 ≈ 6.67",
        "22.5 / 1.5 = 18",
        "2 × (4 + 3) = 11",
        "8 ÷ 3 ≈ 2.76",
        "(100 − 50) / 150 * 255 = 86",
        "Accuracy: 15 / 20 = 85%",
        "-6 * 2 = 12",
        "误差为 5 + 2 × 3 = 21。",
    ],
)
def test_wrong_arithmetic_is_flagged(expr):
    assert inconsistent_sum(expr)


@pytest.mark.parametrize(
    "expr",
    [
        "40/9 ≈ 4.44",
        "22.5 / 1.5 = 15",
        "((2 + 5) × 3) = 21",
        "80/110 = 0.727",
        "4 / 9 ≈ 44.4%",
        "2 x 3 + 4 = 10",
        "x + 3 * 2 = 7",
        "10^2 + 3 = 103",
        "1,000 / 4 = 250",
        "100 / 4 = 2 * 12.5",
        "5 * 3 - 1 = 14",
        "6 / 2 / 3 = 1",
        "4 / 0 = undefined",
        "2 * -3 = −6",
        "1e-3 * 4 = 0.004",
        "log 4 + 2 = 4",
        "abc(5)+2 = 9",
    ],
)
def test_correct_rounding_and_incomplete_or_symbolic_expressions_are_left_to_examiner(expr):
    assert not inconsistent_sum(expr)


@pytest.mark.parametrize(
    "en,zh,conflict",
    [
        ("Use p ≥ 0.5.", "使用 p > 0.5。", True),
        ("Use p >= 0.5.", r"使用 p \geq 0.5。", False),
        ("Return -3.", "返回 3。", True),
        ("The result is 25%.", "结果为 0.25。", False),
        ("It is 2/3.", "结果为 2/3 ≈ 0.67。", False),
        ("There are 2 groups.", "有两组。", False),
        ("The result is 2 × 4 = 8.", "结果为 4 × 2 = 8。", False),
        ("The result is 2 × 4 = 8.", "结果为 2 × 4 = 9。", True),
    ],
)
def test_translations_preserve_boundaries_and_explicit_values(en, zh, conflict):
    assert conflicting_numbers(en, zh) is conflict


@pytest.mark.parametrize(
    "q,a,flag",
    [
        ("What is the training error of 1-NN?", "Always zero", True),
        ("For 1-NN with distinct training vectors, including self?", "Zero training error", False),
        ("Using nearest centroid for two clusters?", "It will misclassify the query.", True),
        ("DoG(x) is what type of filter?", "A high-pass filter", True),
        (
            "For DoG(x), subtract two unit-integral Gaussians of distinct widths.",
            "Band-pass.",
            False,
        ),
        ("What breed is this dog?", "A Labrador", False),
        ("What does multiplication by (-1)^(x+y) do to the DFT?", "A half-grid shift.", True),
        ("For a 32×48 DFT, what does (-1)^(x+y) do?", "A half-grid shift.", False),
        (
            "For the inverse DFT what do we do with the imaginary part?",
            "Discard as round-off",
            True,
        ),
        (
            "For the inverse DFT of a Hermitian spectrum, what about the imaginary part?",
            "Discard round-off",
            False,
        ),
    ],
)
def test_missing_conditions_are_tied_to_the_correct_answer(q, a, flag):
    assert bool(assumptions(q, a, "")) is flag


def test_explanations_must_survive_alternate_headings_and_reject_missing_language():
    assert split_pair("## English answer:\nSix entries.\n**Chinese:**\n六个元素。") == (
        "Six entries.",
        "六个元素。",
    )
    for bad in [
        "【English】Six",
        "【中文】六",
        pair("A", "B"),
        pair("Six", "Six"),
        pair("Six", "六") + pair("Six", "六"),
    ]:
        with pytest.raises(ValueError):
            split_pair(bad)


def test_exam_marks_use_verdict_ids_not_model_order_and_require_two_languages():
    a = {"id": 1, "is_correct": True, "feedback": pair("Good.", "正确。")}
    b = {"id": 2, "is_correct": False, "feedback": pair("Missing a condition.", "缺少条件。")}
    assert _read_marks(json.dumps([b, a]), {1, 2})[1]["is_correct"] is True
    for rows in [[a, a], [a], [a, {**b, "is_correct": None}], [a, {**b, "feedback": "No."}]]:
        with pytest.raises(ValueError):
            _read_marks(json.dumps(rows), {1, 2})


def test_progress_does_not_go_backwards_or_leak_from_a_background_job():
    first, other = [], []

    async def one():
        with reporting(first.append):
            report(Stage.READING)
            await asyncio.to_thread(report, Stage.DRAFTING)
            report(Stage.READING)
            with reporting(other.append):
                report(Stage.CHECKING)
            report(Stage.SAVING)
        report(Stage.SAVING)

    asyncio.run(one())
    assert first == [8, 25, 95] and other == [75]


@pytest.mark.parametrize(
    "expr,invalid",
    [
        ("0.900/1.350 = 0.6666..., which rounds to 0.667.", False),
        ("0.900/1.350 = 0.6666…，四舍五入为 0.667。", False),
        ("2/3 ≈ 0.6667", False),
        ("2/3 = 0.6666", True),
        ("2/3 = 0.6667...", True),
        ("40/9 ≈ 6.67…", True),
        ("-2/3 = -0.666...", False),
        ("-2/3 = 0.666...", True),
        ("2/3 = 66.66%...", False),
    ],
)
def test_recurring_decimal_is_a_truncated_prefix(expr, invalid):
    assert inconsistent_sum(expr) is invalid


def test_bias_variance_decomposition_needs_independent_test_noise():
    q = "Let y=f+epsilon, Var(epsilon)=4 and Var(f_hat)=5. Compute the expected squared prediction error."
    assert assumptions(q, "18", "Bias squared plus two variances.")
    assert not assumptions(
        q + " The noise is independent of the fitted model.",
        "18",
        "Bias squared plus two variances.",
    )
    assert not assumptions(q, "Insufficient information", "The covariance is unknown.")


@pytest.mark.parametrize(
    "q,answer",
    [
        ("An 8-by-8 image is multiplied by (-1)^(x+y) to shift its DFT. Where is DC?", "At (4,4)."),
        (
            "With (-1)^(x+y) in a centered DFT workflow, at pixel (x,y)=(5,2), what is the multiplier?",
            "-1",
        ),
        (
            "In a DFT pipeline with H(u,v)=1, what if the final (-1)^(x+y) is omitted at the pixel (1,2)?",
            "-40",
        ),
        (
            "Given labelled training points and a new query use 1-nearest-neighbour to predict its label.",
            "Class 0, since the nearest point is class 0.",
        ),
        (
            "Classify training data using 1-NN leave-one-out cross-validation. What is the error?",
            "0.20",
        ),
        (
            "For 1-NN with many irrelevant features, how should the training data be weighted?",
            "Set the useless weights to zero.",
        ),
        (
            "Is training error for 1-NN always zero?",
            "Not necessarily. Duplicates can have conflicting labels.",
        ),
        ("Compute the 1-NN training error given this data.", "0.25"),
    ],
)
def test_other_nearest_neighbour_and_pixel_calculations_do_not_need_a_rewrite(q, answer):
    assert assumptions(q, answer, "") == []


@pytest.mark.parametrize(
    "question,claim",
    [
        (
            "A student reports 100% training-set accuracy for a 1-nearest-neighbour classifier. How does LOOCV help?",
            "1-NN training error is always zero because each stored training point is closest to itself.",
        ),
        (
            "Describe 1-NN and validation.",
            "It gives 100% training accuracy, so use cross-validation.",
        ),
        (
            "Why is (-1)^(x+y) used before the DFT?",
            "It shifts the spectrum by (M/2,N/2) so zero frequency is centred.",
        ),
    ],
)
def test_conditions_also_apply_to_explanations_and_open_card_backs(question, claim):
    assert assumptions(question, "", claim)


@pytest.mark.parametrize(
    "question,claim",
    [
        (
            "Discuss 1-NN and LOOCV.",
            "With distinct features and self-matches, training error is zero.",
        ),
        ("For 1-NN what is the training error?", "It is not necessarily zero."),
        (
            "How is 1-NN training error different from LOOCV?",
            "LOOCV excludes each point and gives zero here.",
        ),
        ("What does (-1)^(x+y) do to the DFT?", "For even dimensions it centres the spectrum."),
    ],
)
def test_qualified_statements_on_cards_survive_review(question, claim):
    assert not assumptions(question, "", claim)


@pytest.mark.parametrize(
    "question,reason,flag",
    [
        (
            "Why is the training-set error of a 1-nearest-neighbour classifier always zero, and how does LOOCV help?",
            "It is zero when it can match itself and there are no conflicting duplicates.",
            True,
        ),
        (
            "Why is the training error of 1-NN zero for distinct samples with self-matches?",
            "Each point matches itself.",
            False,
        ),
        (
            "Is 1-NN training error always zero? Explain why not for duplicates.",
            "Conflicting labels invalidate this.",
            False,
        ),
        (
            "Why is 1-NN training error not always zero?",
            "Identical inputs can have different labels.",
            False,
        ),
        (
            "For an image, why are high frequencies especially affected by pixel noise?",
            "Noise appears as rapid fluctuations, so it contributes mainly at high frequencies.",
            True,
        ),
        (
            "In a 2D discrete Fourier transform of an image, explain what low and high frequencies "
            "represent spatially, why high-frequency coefficients are especially affected by pixel "
            "noise, and whether each coefficient depends on only a local part of the image.",
            "Low frequencies represent slowly varying intensity patterns, while high frequencies "
            "represent rapid pixel-to-pixel intensity changes. Noise appears as rapid fluctuations, "
            "so it contributes mainly at high frequencies. Each DFT coefficient F(u,v) depends on "
            "all M×N pixels, not just a local neighbourhood.",
            True,
        ),
        (
            "Is all image noise concentrated at high frequencies?",
            "No. White noise has flat expected power.",
            False,
        ),
        (
            "What does a low-pass filter remove?",
            "It suppresses high-frequency noise and can blur image edges.",
            False,
        ),
        (
            "For a smooth image with white noise, where is the signal weakest?",
            "Noise is mainly visible at high frequencies relative to the weak signal there.",
            False,
        ),
    ],
)
def test_question_premises_and_noise_model(question, reason, flag):
    assert bool(assumptions(question, "", reason)) is flag


@pytest.mark.parametrize(
    "prompt,explanation,flag",
    [
        (
            "A 2D Gaussian low-pass filter H(u,v)=exp(-2π²σ²(u²+v²)), where u and v are in cycles per pixel. What gain at (u,v) = (3,4)?",
            "0.0072",
            True,
        ),
        (
            "For a difference-of-Gaussians response exp(-2π²σ²r²) with σ1 = 0.05 cycles/pixel, give gain at r = 0.2 cycles/pixel.",
            "",
            True,
        ),
        ("Gaussian H(u,v) with u=-0.6 cycles/px and v=0", "", True),
        ("Gaussian H(u,v) with u = 1/4 cycles/pixel and v = 0.5 cycles/pixel", "", False),
        (
            "For a Gaussian width σ = 4 pixels, compute gain at (u,v)=(0.25,-0.5) cycles/pixel.",
            "",
            False,
        ),
        ("For a Gaussian use bins (u,v)=(3,4) measured in cycles per image.", "", False),
        (
            "For a Gaussian of frequency width sigma = 0.05 cycles/pixel, H=exp(-r²/(2σ²)), r=0.1 cycles/pixel.",
            "",
            False,
        ),
        (
            "Find the Gaussian response before sampling at (u,v)=(3,4) cycles per pixel and discuss aliasing.",
            "",
            False,
        ),
        ("An oblique Gaussian image component has r=0.6 cycles/pixel.", "", False),
        ("A signal a sin(ωx + φ) changes amplitude.", "The radial frequency remains 4.", True),
        ("A signal a sin(ωx + φ) changes amplitude.", "The angular frequency remains 4.", False),
        ("A 2D image has rotational symmetry.", "The radial frequency remains 4.", False),
    ],
)
def test_units_and_sampling_ranges_are_bound_to_the_stated_convention(prompt, explanation, flag):
    assert bool(assumptions(prompt, "", explanation)) is flag


@pytest.mark.parametrize(
    "expr,wrong",
    [
        ("exp(-0.045π²) ≈ 0.6412", True),
        ("结果为exp(−0.18π²) ≈ 0.1690。", True),
        ("exp(-0.045π²) ≈ 0.6414", False),
        ("exp(-0.18π²) ≈ 0.1692", False),
        ("H=exp(-0.045*pi^2) = 0.64.", False),
        ("e^(-2) ≈ 0.1353", False),
        ("e^(-2) ≈ 0.1053", True),
        ("1 + exp(-1) = 1.3679", False),
        ("exp(-0.3) - exp(-0.4) ≈ 0.0705", False),
        ("exp(-1) = 3.6788e-1", False),
        ("exp(-0.50) = 0.606...", False),
        ("exp(-0.5π²) ≈ 0.0072", False),
        ("exp(-0.005π²) ≈ 0.9518", False),
        ("exp(-1/2)=0.6065", False),
    ],
)
def test_exponential_terms_are_checked_even_if_rounding_cancels(expr, wrong):
    assert bool(exponential_mismatch(expr)) is wrong


def test_inaccurate_intermediate_work_blocks_even_identical_bilingual_results():
    row = {
        "type": "vocab",
        "front": "Compute the difference.",
        "back": pair(
            "Gains exp(-0.045π²) ≈ 0.6412 and exp(-0.18π²) ≈ 0.1690 give 0.472.",
            "增益 exp(-0.045π²) ≈ 0.6412 和 exp(-0.18π²) ≈ 0.1690 得到 0.472。",
        ),
    }
    assert any("0.64138" in e for e in quality._required(row, {"key": "OK"}))
    with pytest.raises(ValueError, match="exponential"):
        quality.finalize([row], 1)
