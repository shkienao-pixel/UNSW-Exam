"""Domain-specific counterexamples from lecturer material. Ask for a rewrite, never set a key."""

from __future__ import annotations

import re
import unicodedata


def assumptions(prompt: str, selected: str, english: str) -> list[str]:
    """Look at the selected option, not statements intentionally used as distractors."""
    q, answer, reason = [
        unicodedata.normalize("NFKC", value).casefold().replace("−", "-")
        for value in (prompt, selected, english)
    ]
    text = q + " " + answer + " " + reason
    points = []
    # LOOCV in the *question* does not justify an unconditional claim about
    # resubstitution in the explanation. Inspect reference backs as well as MCQs.
    metric = (
        r"(?:train(?:ing)?[- ](?:(?:set|data)[- ])?(?:error|accuracy|misclassification|performance)"
        r"|resubstitution|error (?:rate )?on (?:the )?training"
        r"|classif(?:y|ies) (?:all |each |every )(?:the )?training)"
    )
    perfect = r"(?:\bzero\b|(?<![\d.])0(?![.\d])|100\s*%|\bperfect(?:ly)?\b)"
    claim = answer + " " + reason
    one_nn = re.search(r"\b(?:1|one)[ -]?(?:nn|nearest)|\bk\s*=\s*1\b", text)
    context = (
        r"distinct|unique|duplicat|conflicting|no ties|breaks? ties|tie.break|"
        r"different labels|identical (?:inputs|features|vectors)"
    )
    # "Is it always ...?" invites a counterexample, "Why is it always ...?"
    # teaches a false premise even if the back of the same card is qualified.
    premise = (
        re.search(r"\bwhy\b|\bshow that\b|\bprove that\b", q)
        and re.search(r"\balways\b|\bguaranteed\b", q)
        and re.search(metric, q)
        and re.search(perfect, q)
        and not re.search(
            context + r"|not always|why (?:can|might) .{1,32} fail|critique|disprove", q
        )
    )
    claimed = re.search(
        rf"{metric}[^.;!?\n]{{0,36}}{perfect}|{perfect}[\s-]{{1,4}}{metric}", claim
    ) or (
        re.search(metric, q)
        and re.search(perfect, answer or reason)
        and not re.search(
            r"leave.one.out|\bloocv\b|cross.validation|exclud(?:ed|es?|ing) (?:itself|the query)",
            q,
        )
    )
    if one_nn and (
        premise
        or (
            claimed
            and not re.search(
                context
                + r"|unless|not (?:always|guaranteed|necessarily)|may (?:not|be)|need not|cannot guarantee",
                text,
            )
        )
    ):
        points.append(
            "Remove 'always' from the question and both answers. For zero resubstitution error "
            "state in the question that every training vector is distinct and the query includes "
            "itself. Explain the limit in both languages: conflicting duplicates can break the rule."
        )
    if (
        "centroid" in q
        and re.search(
            r"multi.?modal|two (?:distinct )?(?:clusters|modes)|multiple (?:clusters|modes)", q
        )
        and re.search(
            r"will (?:perform poorly|misclassify|fail)|cannot classify|must (?:fail|misclassify)",
            answer,
        )
        and not re.search(r"\d\s*,\s*\d|(?:centroids?|means?) (?:are|at)\s*[=(-]?\d", q)
    ):
        points.append(
            "Multiple modes alone cannot guarantee a mistake. Give centroid and query coordinates and ask which class is selected."
        )
    if re.search(
        r"difference[- ]of[- ]gaussians?|\bdog(?:\s+filter|\s*\(|\s*=|\s+kernel)|\bdog\b(?=.*gaussian)",
        text,
    ):
        if re.search(
            r"high[- ]?(?:pass|frequenc)|low[- ]?pass|band[- ]?pass|laplacian|dc (?:gain|response)",
            text,
        ):
            if not re.search(
                r"equal (?:weight|amplitude|area|coefficient|gain)|unit[- ](?:sum|integral|area|mass)|normali[sz]ed|a_?1\s*=\s*a_?2",
                q,
            ) or (
                re.search("high[- ]?(?:pass|frequenc)", answer)
                and not re.search(
                    "not |rather than|unlike|suppress|attenuat|approach|tends to|vanish|zero",
                    answer,
                )
            ):
                points.append(
                    "Rewrite as a DC-gain calculation with two explicitly unit-integral Gaussians "
                    "of different widths and equal unit weights. H(0)=1−1=0 and the response tends "
                    "to zero at high frequencies. The passband is intermediate. Do not identify "
                    "edge enhancement with a pure high-pass response."
                )
    # A half-grid shift is exact for even dimensions. A local sign or
    # multiplication question is well-defined without knowing the array size.
    if (
        re.search(r"\(-1\)\s*(?:\^|x\+y)|checkerboard", text)
        and re.search("dft|fourier|spectrum|frequenc", text)
        and re.search(
            r"shift|dc (?:term|component)|center|centre|zero.frequency|origin|half.grid",
            text,
        )
        and not re.search(r"\b(?:even|odd|parity)\b|\d+\s*(?:[×x]|-?by-?|\\times)\s*\d+", text)
        and not re.search(
            r"\bat (?:the )?(?:pixel|position|coordinate)|\bmultiplier\b|pixel (?:intensity|value)|h\(u,\s*v\)\s*=\s*1\b",
            q,
        )
    ):
        points.append(
            "State in the question that the DFT uses an image with both dimensions even for an exact half-grid frequency shift."
        )
    if (
        re.search(r"\bnoise\b", text)
        and re.search(r"\b(?:pixel|image|fourier|dft|spectr\w*)\b", text)
        and re.search(
            r"\bnoise\b[^.?!]{0,120}\b(?:mainly|mostly|primarily|concentrated|only|always|predominantly)\b[^.?!]{0,30}\bhigh[ -]?frequenc|"
            r"\bhigh[ -]?frequenc\w*[^.?!]{0,48}\b(?:mainly|mostly|always|only)\b[^.?!]{0,20}\bnoise\b",
            claim,
        )
        and not re.search(
            r"not (?:necessarily |always )?(?:mainly|only|concentrated|true)|"
            r"high[ -]?frequency noise|high[ -]?pass (?:filtered |shaped )?noise|"
            r"(?:flat|constant|uniform|equal) (?:expected )?(?:power|spectrum)|"
            r"depends on (?:the )?(?:type of )?noise|noise (?:model|spectrum) (?:matters|depends)|"
            r"signal[ -]to[ -]noise|relative to|compared (?:with|to)|not all noise",
            text,
        )
    ):
        points.append(
            "Do not assume arbitrary noise has most of its energy at high frequencies. Specify "
            "a smooth scene plus additive white noise: its expected power is flat, but the signal "
            "is weaker at high frequencies, so noise is relatively more visible there. Qualify "
            "the question and both answers."
        )
    if (
        "imaginary" in text
        and re.search("inverse (?:2d )?(?:dft|fourier)|idft|ifft", text)
        and re.search("discard|zero|negligible|round.off|numerical", answer or reason)
        and not re.search(
            "hermitian|conjugate.symmetr|real (?:spatial|output)|real.valued output|real even|real and (?:even|symmetric)",
            q,
        )
    ):
        points.append(
            "State in the question that the filtered spectrum is conjugate symmetric, otherwise the inverse transform can be complex."
        )
    if (
        re.search(r"expected (?:squared |prediction )|bias[-– ]variance|e\s*\[\s*\(\s*y\s*-", q)
        and re.search(r"var\s*\(|variance", q)
        and re.search(r"noise|epsilon|ε", q)
        and re.search(r"bias|variance", reason)
        and not re.search(
            r"independen|uncorrelated|covariance|cov\s*\(|fresh (?:test|observation)|new observation|bias\s*(?:\^?2|squared)\s*\+",
            q,
        )
        and not re.search(r"insufficient|cannot|not enough|undetermined|depends", answer)
    ):
        points.append(
            "For a numerical bias-variance decomposition at fixed x, specify fresh zero-mean "
            "test noise independent of the fitted predictor (or zero covariance), otherwise the "
            "cross term need not vanish. Give the bias convention before squaring."
        )
    return points
