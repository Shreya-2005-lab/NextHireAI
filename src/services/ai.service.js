require("dotenv").config();

const { GoogleGenAI } = require("@google/genai");
const {z} = require("zod");
const puppeteer = require("puppeteer")

const ai = new GoogleGenAI({
  apiKey: process.env.GOOGLE_GENAI_API_KEY
});

const interviewReportSchema = z.object({
    matchScore: z.number().describe("A score between 0 and 100 indicating how well the candidate's profile matches the job describe"),
    technicalQuestions: z.array(z.object({
        question: z.string().describe("The technical question that can be asked in the interview"),
        intention: z.string().describe("The intention of interviewer behind asking this question"),
        answer: z.string().describe("How to answer this question, what points to cover, what approach to take etc.")
    })).describe("Technical questions that can be asked in the interview along with their intention and how to answer them"),
    behavioralQuestions: z.array(z.object({
        question: z.string().describe("The behavioral question that can be asked in the interview"),
        intention: z.string().describe("The intention of interviewer behind asking this question"),
        answer: z.string().describe("How to answer this question, what points to cover, etc.")
    })).describe("Behavioral questions that can be asked in the interview along with their intention and how to answer them"),
    skillGaps: z.array(z.object({
        skill: z.string().describe("The skill which the candidate is lacking"),
        severity: z.enum([ "low", "medium", "high" ]).describe("The severity of this skill gap, i.e. how important is this skill for the job and how much it can impact the candidate's chances")
    })).describe("List of skill gaps in the candidate's profile along with their severity"),
    preparationPlan: z.array(z.object({
        day: z.number().describe("The day number in the preparation plan, starting from 1"),
        focus: z.string().describe("The main focus of this day in the preparation plan, e.g. data structures, system design, mock interviews etc."),
        tasks: z.array(z.string()).describe("List of tasks to be done on this day to follow the preparation plan, e.g. read a specific book or article, solve a set of problems, watch a video etc.")
    })).describe("A day-wise preparation plan for the candidate to follow in order to prepare for the interview effectively"),
    title: z.string().describe("The title of the job for which the interview report is generated"),
})

function toGeminiJsonSchema(schema) {
    const jsonSchema = z.toJSONSchema(schema)
    delete jsonSchema.$schema
    return jsonSchema
}

async function generateInterviewReport({ resume, selfDescription, jobDescription }) {


    const prompt = `Generate an interview report for a candidate with the following details:
                        Resume: ${resume}
                        Self Description: ${selfDescription}
                        Job Description: ${jobDescription}
                        Return one JSON object matching the required response schema. Do not return an array or a resume summary.
`


    const response = await ai.models.generateContent({
        model: "gemini-3-flash-preview",
        // model: "gemini-3.8-flash",
        // model: "gemini-2.5-flash",
        contents: prompt,
        config: {
            responseMimeType: "application/json",
            responseJsonSchema: toGeminiJsonSchema(interviewReportSchema),
        }
    })

    return interviewReportSchema.parse(JSON.parse(response.text))


}

async function generatePdfFromHtml(htmlContent) {
    const browser = await puppeteer.launch()
    try {
        const page = await browser.newPage()
        await page.emulateMediaType("print")
        await page.setContent(htmlContent, { waitUntil: "networkidle0" })
        await page.addStyleTag({
            content: `
                @page { size: A4; margin: 10mm; }
                html, body {
                    width: 190mm !important;
                    height: 277mm !important;
                    min-width: 0 !important;
                    min-height: 0 !important;
                    margin: 0 !important;
                    padding: 0 !important;
                    overflow: hidden !important;
                }
                body {
                    position: relative !important;
                    display: block !important;
                    box-sizing: border-box !important;
                }
                #resume-fit {
                    position: absolute !important;
                    top: 0 !important;
                    left: 0 !important;
                    width: 190mm !important;
                    transform-origin: top left !important;
                }
            `
        })

        await page.evaluate(() => {
            const content = document.createElement("div")
            content.id = "resume-fit"

            while (document.body.firstChild) {
                content.appendChild(document.body.firstChild)
            }

            document.body.appendChild(content)
        })

        await page.evaluate(() => {
            const content = document.getElementById("resume-fit")
            const pageWidth = 190 * 96 / 25.4
            const pageHeight = 277 * 96 / 25.4
            const contentWidth = Math.max(content.scrollWidth, content.getBoundingClientRect().width)
            const contentHeight = Math.max(content.scrollHeight, content.getBoundingClientRect().height)
            const scale = Math.min(1, pageWidth / contentWidth, pageHeight / contentHeight)

            content.style.transform = `scale(${scale})`
        })

        return await page.pdf({
            format: "A4",
            margin: {
                top: "10mm",
                bottom: "10mm",
                left: "10mm",
                right: "10mm"
            },
            preferCSSPageSize: true,
            printBackground: true
        })
    } finally {
        await browser.close()
    }
}


async function generateResumePdf({ resume, selfDescription, jobDescription }) {

    const resumePdfSchema = z.object({
        html: z.string().describe("The HTML content of the resume which can be converted to PDF using any library like puppeteer")
    })

    const prompt = `Generate resume for a candidate with the following details:
                        Resume: ${resume}
                        Self Description: ${selfDescription}
                        Job Description: ${jobDescription}

                        the response should be a JSON object with a single field "html" which contains the HTML content of the resume which can be converted to PDF using any library like puppeteer.
                        The resume should be tailored for the given job description and should highlight the candidate's strengths and relevant experience. The HTML content should be well-formatted and structured, making it easy to read and visually appealing.
                        The content of resume should be not sound like it's generated by AI and should be as close as possible to a real human-written resume.
                        you can highlight the content using some colors or different font styles but the overall design should be simple and professional.
                        The content should be ATS friendly, i.e. it should be easily parsable by ATS systems without losing important information.
                        The resume must fit on exactly one A4 page in a compact, professional Overleaf-style layout with clear headings, tight spacing, and compact typography. Preserve all important facts from the source: every role, degree, project, skill, certification, date, achievement, metric, and relevant link. Do not drop a section, project, skill, or distinct achievement just to fit. Condense wording and combine related bullets only when no important detail is lost. Keep the technical methods, responsibilities, and outcomes that distinguish each project or role. Use concise bullets, a compact skills section, and about 9pt body text if needed. Do not invent details.
                    `

    const response = await ai.models.generateContent({
        model: "gemini-3-flash-preview",
        // model: "gemini-3.8-flash",
        contents: prompt,
        config: {
            responseMimeType: "application/json",
            responseJsonSchema: toGeminiJsonSchema(resumePdfSchema),
        }
    })


    const jsonContent = resumePdfSchema.parse(JSON.parse(response.text))

    const pdfBuffer = await generatePdfFromHtml(jsonContent.html)

    return pdfBuffer

}

module.exports = { generateInterviewReport, generateResumePdf }