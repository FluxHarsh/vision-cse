import RecruitmentShell from '../components/RecruitmentShell'

const sections = 'ABCDEFGHIJ'.split('')
const verticals = ['Technical', 'Technical + Sponsorship', 'Technical + Graphic Designer']

export default function RecruitmentPage() {
  return <RecruitmentShell>
    <h1>Recruitment form</h1>
    <form className="application-form" onSubmit={event => event.preventDefault()}>
      <div className="field-grid">
        <label className="field"><span>Full name <b>*</b></span><input name="fullName" autoComplete="name" required /></label>
        <label className="field"><span>Contact number <b>*</b></span><input name="contact" type="tel" autoComplete="tel" required /></label>
        <label className="field"><span>Email address <b>*</b></span><input name="email" type="email" autoComplete="email" required /></label>
        <label className="field"><span>Scholar number <b>*</b></span><input name="scholarNumber" required /></label>
        <label className="field"><span>Branch <b>*</b></span><select name="branch" defaultValue="" required><option value="" disabled>Select branch</option><option>CSE</option><option>MDS</option></select></label>
        <fieldset className="field"><legend>Section <b>*</b></legend><div className="choice-row">{sections.map(section => <label className="choice" key={section}><input type="radio" name="section" value={section} required /><span>{section}</span></label>)}</div></fieldset>
      </div>
      <fieldset className="field vertical-field"><legend>Vertical <b>*</b></legend><div className="vertical-options">{verticals.map(vertical => <label className="vertical-option" key={vertical}><input type="radio" name="vertical" value={vertical} required /><span>{vertical}</span></label>)}</div></fieldset>
      <div className="field-grid links-grid">
        <label className="field"><span>Resume link</span><input name="resume" type="url" placeholder="https://" /></label>
        <label className="field"><span>Codeforces</span><input name="codeforces" type="url" placeholder="https://" /></label>
        <label className="field"><span>CodeChef</span><input name="codechef" type="url" placeholder="https://" /></label>
        <label className="field"><span>LeetCode</span><input name="leetcode" type="url" placeholder="https://" /></label>
      </div>
      <button className="submit-button" type="submit" disabled>Applications opening soon</button>
    </form>
  </RecruitmentShell>
}
